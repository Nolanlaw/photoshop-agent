import { createHash } from 'node:crypto';
import { constants, copyFileSync, createReadStream, lstatSync, mkdtempSync, readFileSync,
  realpathSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join } from 'node:path';
import { z } from '../../runtime/photoshop/node_modules/zod/index.js';
import { ColorPipelineContract, inspectCubeLut } from '../core/color-pipeline-contract.mjs';
import { assertSafeNewOutput, sameFileIdentity } from '../daemon/file-guard.mjs';

const object = z.strictObject;
const number = (min, max) => z.number().min(min).max(max);
const integer = (min, max) => z.int().min(min).max(max);
const percent = number(0, 100);
const delta = integer(-100, 100);
const name = z.string().min(1).max(180).refine(value =>
  value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value), 'Use a trimmed, printable name');
const actionName = name.regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _().+-]{0,119}$/u, 'Use a literal action/set name');
const file = z.string().min(1).max(4096).refine(value =>
  isAbsolute(value) && !value.includes('\0') && !value.split(/[\\/]/).includes('..'), 'Use an absolute file path');
const edits = { source_path: file, output_path: file, dry_run: z.boolean().default(false),
  timeout_ms: integer(1000, 600000).default(30000) };
const point = z.tuple([number(0, 100000), number(0, 100000)]);
const curvePoint = z.tuple([integer(0, 255), integer(0, 255)]);
const lab = z.tuple([number(0, 100), number(-128, 127), number(-128, 127)]);
const rgb = z.tuple([integer(0, 255), integer(0, 255), integer(0, 255)]);
const channel = z.enum(['composite', 'red', 'green', 'blue']).default('composite');
const range255 = z.tuple([integer(0, 255), integer(0, 255)]);
const balance = z.tuple([delta, delta, delta]);
const brush = object({ size_px: number(1, 5000), hardness: percent.default(80), opacity: percent.default(100) });
const quad = z.tuple([point, point, point, point]);

const selection = object({ ...edits, selection_channel: name.default('Creative Selection'),
  operations: z.array(z.discriminatedUnion('kind', [
    object({ kind: z.literal('color_range'), minimum_lab: lab, maximum_lab: lab, fuzziness: integer(0, 200).default(40) }),
    object({ kind: z.literal('feather'), radius_px: number(0.1, 250) }),
    object({ kind: z.literal('modify'), mode: z.enum(['expand', 'contract', 'border', 'smooth']), radius_px: integer(1, 250) }),
    ...['add_to', 'subtract_from', 'intersect_with'].map(kind => object({ kind: z.literal(kind), channel_name: name })),
    object({ kind: z.literal('vector_mask'), path_name: name, layer_name: name }),
  ])).min(1).max(32),
});

const adjustment = object({ ...edits, adjustments: z.array(z.discriminatedUnion('kind', [
  object({ kind: z.literal('curves'), name, channel, points: z.array(curvePoint).min(2).max(16) }),
  object({ kind: z.literal('levels'), name, channel, input: range255, gamma: number(0.01, 9.99), output: range255.default([0, 255]) }),
  object({ kind: z.literal('hue_saturation'), name, hue: integer(-180, 180), saturation: delta, lightness: delta }),
  object({ kind: z.literal('color_balance'), name, shadows: balance, midtones: balance, highlights: balance,
    preserve_luminosity: z.boolean().default(true) }),
  object({ kind: z.literal('selective_color'), name, method: z.enum(['relative', 'absolute']).default('relative'),
    colors: z.array(object({ range: z.enum(['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas', 'whites', 'neutrals', 'blacks']),
      cyan: delta, magenta: delta, yellow: delta, black: delta })).min(1).max(9) }),
  object({ kind: z.literal('gradient_map'), name, stops: z.array(object({ position: percent, rgb })).min(2).max(16),
    reverse: z.boolean().default(false), dither: z.boolean().default(true) }),
  object({ kind: z.literal('color_lookup'), name, lut_path: file, color_contract: z.record(z.string(), z.json()).optional() }),
])).min(1).max(16) });

const warp = z.discriminatedUnion('operation', [
  object({ ...edits, operation: z.literal('perspective_warp'), layer_name: name, source_quad: quad, target_quad: quad }),
  object({ ...edits, operation: z.literal('displace'), layer_name: name, map_path: file,
    horizontal_scale: integer(-999, 999), vertical_scale: integer(-999, 999),
    map_fit: z.enum(['stretch_to_fit', 'tile']).default('stretch_to_fit'),
    edges: z.enum(['repeat_edge_pixels', 'wrap_around']).default('repeat_edge_pixels') }),
  object({ ...edits, operation: z.literal('liquify_mesh'), layer_name: name, mesh_path: file }),
]);

const stack = z.discriminatedUnion('operation', [
  object({ ...edits, operation: z.literal('focus_median_stack'), inputs: z.array(file).min(1).max(31),
    mode: z.enum(['mean', 'median', 'maximum', 'minimum']).default('median'), layer_name: name.default('Creative Image Stack') }),
  object({ ...edits, operation: z.literal('play_action'), action_set: actionName, action_name: actionName, action_path: file.optional() }),
  object({ operation: z.literal('csv_batch_plan'), csv_path: file, dry_run: z.boolean().default(true) }),
]);

const timeline = z.discriminatedUnion('operation', [
  object({ ...edits, operation: z.literal('initialize_frame_animation'),
    frames: z.array(object({ delay_s: number(0.01, 60), visible_layers: z.array(name).max(100).optional() })).min(1).max(120) }),
  object({ ...edits, operation: z.literal('initialize_keyframes'), layer_name: name, frame_rate: number(1, 120),
    keyframes: z.array(object({ frame: integer(0, 100000), opacity: percent })).min(1).max(120) }),
  object({ ...edits, operation: z.literal('stroke_path'), layer_name: name, path_name: name, brush,
    points: z.array(object({ anchor: point, left: point.optional(), right: point.optional() })).min(2).max(128).optional(),
    closed: z.boolean().default(false), color: rgb.default([0, 0, 0]) }),
  object({ operation: z.literal('human_handoff'), source_path: file, output_path: file.optional(),
    layer_name: name, brush, dry_run: z.boolean().default(true) }),
]);

function issue(code, message) {
  return Object.assign(new Error(message), { code });
}

function inputFile(path, extensions) {
  const actual = realpathSync.native(path);
  if (!statSync(actual).isFile() || (extensions && !extensions.includes(extname(actual).toLowerCase()))) {
    throw issue('INVALID_ASSET', 'Expected an existing file' + (extensions ? ' with extension ' + extensions.join(', ') : ''));
  }
  return actual;
}

async function digest(path) {
  const hash = createHash('sha256');
  const before = statSync(path, { bigint: true });
  for await (const data of createReadStream(path)) hash.update(data);
  const after = statSync(path, { bigint: true });
  if (['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some(key => before[key] !== after[key])) {
    throw issue('ASSET_CHANGED_DURING_READ', 'Input changed while hashing');
  }
  return hash.digest('hex');
}

function distinctPaths(paths) {
  if (paths.some((path, i) => paths.slice(0, i).some(prior => sameFileIdentity(path, prior)))) {
    throw issue('BATCH_INPUT_REUSED', 'Each input must have a unique file identity');
  }
}

function newPsd(sources, path) {
  if (!['.psd', '.psb'].includes(extname(path).toLowerCase())) throw issue('INVALID_OUTPUT_FORMAT', 'Use a new PSD or PSB');
  return assertSafeNewOutput(sources, path);
}

function uniqueNames(names) {
  if (new Set(names).size !== names.length) throw issue('DUPLICATE_NAME', 'Names must be distinct within the recipe');
}

function strictlyIncreasing(values, label) {
  if (values.some((value, index) => index > 0 && values[index - 1] >= value)) {
    throw issue('INVALID_ORDER', label + ' must be strictly increasing');
  }
}

function validateQuad(points) {
  const turns = points.map((p, i) => {
    const q = points[(i + 1) % 4], r = points[(i + 2) % 4];
    return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
  });
  if (!turns.every(turn => turn > 0) && !turns.every(turn => turn < 0)) {
    throw issue('INVALID_QUAD', 'Provide four distinct convex corners in perimeter order');
  }
  return Math.sign(turns[0]);
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', state = 'start';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (state === 'quoted') {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else state = 'closed';
      continue;
    }
    if (ch === ',' || ch === '\n' || ch === '\r') {
      row.push(field);
      field = '';
      state = 'start';
      if (ch !== ',') { rows.push(row); row = []; }
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else if (ch === '"' && state === 'start') {
      state = 'quoted';
    } else {
      if (ch === '"' || state === 'closed') throw issue('INVALID_CSV', 'Malformed quoting in the CSV data set');
      field += ch;
      state = 'plain';
    }
  }
  if (state === 'quoted') throw issue('INVALID_CSV', 'Unterminated CSV field');
  if (row.length || field || state !== 'start') rows.push([...row, field]);
  return rows.filter(record => record.length !== 1 || record[0] !== '');
}

async function csvBatch(args) {
  const csvPath = inputFile(args.csv_path, ['.csv']);
  if (statSync(csvPath).size > 1024 * 1024) throw issue('CSV_TOO_LARGE', 'CSV input is limited to one MiB');
  const data = readFileSync(csvPath);
  const [header, ...rows] = parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(data));
  if (!header || header.length > 64 || !header.includes('input_path') || !header.includes('output_path') ||
      header.some(value => !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(value)) || !rows.length || rows.length > 1000) {
    throw issue('INVALID_CSV', 'Provide input_path and output_path columns and 1–1000 data rows');
  }
  uniqueNames(header);
  const entries = rows.map(row => {
    if (row.length !== header.length) throw issue('INVALID_CSV', 'Each data row must match the header length');
    const { input_path, output_path, expected_sha256, ...variables } = Object.fromEntries(header.map((key, i) => [key, row[i]]));
    if (expected_sha256 && !/^[a-f0-9]{64}$/.test(expected_sha256)) throw issue('INVALID_CSV', 'Invalid expected_sha256');
    if (Object.values(variables).some(value => value.length > 4096 || value.includes('\0'))) throw issue('INVALID_CSV', 'Invalid variable value');
    return { input_path: inputFile(file.parse(input_path)), output_path: file.parse(output_path),
      expected_output_sha256: expected_sha256 || null, variables };
  });
  const inputs = [csvPath, ...entries.map(entry => entry.input_path)];
  distinctPaths(inputs);
  const targets = new Set();
  for (const entry of entries) {
    entry.output_path = assertSafeNewOutput(inputs, entry.output_path);
    const key = process.platform === 'win32' ? entry.output_path.toLowerCase() : entry.output_path;
    if (targets.has(key)) throw issue('BATCH_OUTPUT_REUSED', 'Each CSV output path must be unique');
    targets.add(key);
    entry.input_sha256 = await digest(entry.input_path);
  }
  return { ok: true, dry_run: args.dry_run, execution: 'plan_only', csv_path: csvPath,
    csv_sha256: createHash('sha256').update(data).digest('hex'), jobs: entries,
    verification: ['check_inputs_against_manifest', 'create_outputs_exclusively', 'compare_or_record_output_sha256'] };
}

const checks = {
  selection: ['saved_selection_alpha_channel', 'vector_mask_after_reopen', 'mask_complement_zero_pixel_delta'],
  adjustment: ['adjustment_layers_after_reopen', 'source_pixels_unchanged', 'histogram_and_color_contract_readback'],
  warp: ['smart_object_after_reopen', 'editable_warp_or_filter', 'inspect_roi_at_100_percent'],
  stack: ['editable_stack_object', 'open_smart_object_and_inspect_component_layers', 'source_hashes_unchanged'],
  timeline: ['editable_timeline_or_bezier_path', 'reopen_frames_or_keyframes', 'inspect_decoded_frames_or_stroke_at_100_percent'],
};

async function planRecipe(kind, args) {
  const { dry_run, timeout_ms, ...plan } = args;
  plan.source_path = inputFile(plan.source_path);
  const inputs = [plan.source_path], dependencies = [];
  const dependency = (object, key, extensions, sha256) => {
    object[key] = inputFile(object[key], extensions);
    inputs.push(object[key]);
    dependencies.push({ object, key, sha256 });
  };
  if (kind === 'selection') {
    for (const operation of plan.operations) {
      if (operation.kind === 'color_range' && operation.minimum_lab.some((min, i) => min > operation.maximum_lab[i])) {
        throw issue('INVALID_COLOR_RANGE', 'Each minimum Lab component must be at most its maximum');
      }
      if (operation.channel_name === plan.selection_channel) throw issue('SELECTION_CHANNEL_REUSED', 'Choose a new selection channel');
    }
    const vectorMasks = plan.operations.filter(operation => operation.kind === 'vector_mask');
    plan.mask_complement_check = { method: 'compare_decoded_pixels_outside_saved_mask',
      mask_channel: vectorMasks.length === plan.operations.length ? null : plan.selection_channel,
      vector_mask_layers: vectorMasks.map(operation => operation.layer_name), allowed_changed_pixels: 0 };
  }
  if (kind === 'adjustment') {
    uniqueNames(plan.adjustments.map(item => item.name));
    for (const item of plan.adjustments) {
      if (item.kind === 'curves') strictlyIncreasing(item.points.map(([x]) => x), 'Curve inputs');
      if (item.kind === 'levels' && (item.input[0] >= item.input[1] || item.output[0] > item.output[1])) {
        throw issue('INVALID_LEVELS', 'Supply increasing levels with a nonzero input interval');
      }
      if (item.kind === 'selective_color') uniqueNames(item.colors.map(color => color.range));
      if (item.kind === 'gradient_map') strictlyIncreasing(item.stops.map(stop => stop.position), 'Gradient stops');
      if (item.kind !== 'color_lookup') continue;
      const path = inputFile(item.lut_path, ['.cube']);
      const verified = inspectCubeLut(path);
      if (verified.status !== 'ANNOTATED') throw issue('UNANNOTATED_LUT_FORBIDDEN', 'Declare input and output spaces in the .cube header');
      if (item.color_contract) {
        const baseDir = dirname(plan.source_path);
        const contract = new ColorPipelineContract(item.color_contract, { baseDir });
        const present = contract.value.luts.some(lut =>
          sameFileIdentity(path, isAbsolute(lut.path) ? lut.path : join(baseDir, lut.path)) && lut.sha256 === verified.sha256);
        if (!present) throw issue('LUT_CONTRACT_MISSING_ENTRY', 'Color contract must bind the selected .cube');
        delete item.color_contract;
      }
      item.lut_validation = verified;
      item.lut_name = basename(path);
      dependency(item, 'lut_path', ['.cube'], verified.sha256);
    }
  }
  if (kind === 'warp') {
    if (plan.operation === 'perspective_warp' && validateQuad(plan.source_quad) !== validateQuad(plan.target_quad)) {
      throw issue('INVALID_QUAD', 'Both quadrilaterals need matching corner orientation');
    }
    if (plan.operation === 'displace') dependency(plan, 'map_path', ['.psd']);
    if (plan.operation === 'liquify_mesh') dependency(plan, 'mesh_path', ['.msh']);
  }
  if (plan.operation === 'focus_median_stack') {
    plan.inputs = plan.inputs.map(path => inputFile(path));
    inputs.push(...plan.inputs);
    distinctPaths(inputs);
  }
  if (plan.action_path) dependency(plan, 'action_path', ['.atn']);
  if (plan.keyframes) strictlyIncreasing(plan.keyframes.map(key => key.frame), 'Keyframe positions');
  if (plan.frames) for (const frame of plan.frames) uniqueNames(frame.visible_layers ?? []);
  if (plan.output_path) plan.output_path = newPsd(inputs, plan.output_path);
  return { plan, inputs, dependencies, dry_run, timeout_ms };
}

const jsxHelpers = String.raw`
function s(key) { return stringIDToTypeID(key); }
function c(key) { return charIDToTypeID(key); }
function run(event, descriptor) { return executeAction(s(event), descriptor, DialogModes.NO); }
function act(event, descriptor) { return executeAction(c(event), descriptor, DialogModes.NO); }
function current(klass, property) {
  var ref = new ActionReference();
  if (property) ref.putProperty(s("property"), s(property));
  ref.putEnumerated(s(klass), s("ordinal"), s("targetEnum"));
  return ref;
}
function objectWhere(container, exactName, descend, matches) {
  for (var i = 0; i < container.length; ++i) {
    var item = container[i];
    if (item.name === exactName) matches.push(item);
    if (descend && item.typename === "LayerSet") objectWhere(item.layers, exactName, true, matches);
  }
}
function named(container, exactName, descend) {
  var matches = [];
  objectWhere(container, exactName, descend, matches);
  if (matches.length !== 1) throw new Error("Expected one item named " + exactName);
  return matches[0];
}
function unused(container, exactName, descend) {
  var matches = [];
  objectWhere(container, exactName, descend, matches);
  if (matches.length) throw new Error("Name already in use: " + exactName);
}
function chooseLayer(doc, layerName) {
  doc.activeLayer = named(doc.layers, layerName, true);
  return doc.activeLayer;
}
function useFile(path, callback) {
  var file = new File(path), opened = false, doc = null;
  var previous = app.documents.length ? app.activeDocument : null;
  try {
    for (var i = 0; i < app.documents.length; ++i) {
      var pathOfDocument = null;
      try { pathOfDocument = app.documents[i].fullName.fsName; } catch (unsaved) {}
      if (pathOfDocument && pathOfDocument.toLowerCase() === file.fsName.toLowerCase()) {
        doc = app.documents[i];
        if (!doc.saved) throw new Error("Save the source version before making a work copy");
        break;
      }
    }
    if (!doc) { doc = app.open(file); opened = true; }
    return callback(doc);
  } finally {
    if (doc && opened) doc.close(SaveOptions.DONOTSAVECHANGES);
    if (previous) app.activeDocument = previous;
  }
}
function binary(path) {
  var file = new File(path);
  file.encoding = "BINARY";
  if (!file.open("r")) throw new Error("Cannot read a verified input");
  try { return file.read(); } finally { file.close(); }
}
function integers(values) {
  var list = new ActionList();
  for (var i = 0; i < values.length; ++i) list.putInteger(values[i]);
  return list;
}
function color3(values, ids) {
  var d = new ActionDescriptor();
  for (var i = 0; i < 3; ++i) d.putDouble(c(ids[i]), values[i]);
  return d;
}
function pixels(value) { return Number(value.as("px")); }
function rect(doc) { return [pixels(doc.width), pixels(doc.height)]; }
function setValue(ref, key, value) {
  var d = new ActionDescriptor();
  d.putReference(s("null"), ref);
  d.putObject(s("to"), s(key), value);
  run("set", d);
}
function saveCopy(doc, destination) {
  if (destination.exists) throw new Error("The work-copy output already exists");
  if (/[.]psb$/i.test(destination.name)) {
    var d = new ActionDescriptor(), settings = new ActionDescriptor();
    settings.putBoolean(s("layers"), true); settings.putBoolean(s("embedProfiles"), true);
    d.putObject(s("as"), s("largeDocumentFormat"), settings);
    d.putPath(s("in"), destination); d.putBoolean(s("copy"), true);
    run("save", d);
  } else {
    var settings = new PhotoshopSaveOptions(); settings.layers = true; settings.embedColorProfile = true;
    doc.saveAs(destination, settings, true, Extension.LOWERCASE);
  }
}
function json(value) {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  if (typeof value === "string") return '"' + value.replace(/[\x00-\x1f"\\\u2028\u2029]/g, function (ch) {
    return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
  }) + '"';
  var fields = [], key;
  if (value instanceof Array) {
    for (key = 0; key < value.length; ++key) fields.push(json(value[key]));
    return "[" + fields.join(",") + "]";
  }
  for (key in value) if (value.hasOwnProperty(key)) fields.push(json(key) + ":" + json(value[key]));
  return "{" + fields.join(",") + "}";
}
`;

const selectionJsx = String.raw`
function edit(doc) {
  var combine = { add_to: SelectionType.EXTEND, subtract_from: SelectionType.DIMINISH, intersect_with: SelectionType.INTERSECT };
  var hasSelection = false, maskLayers = [];
  for (var i = 0; i < plan.operations.length; ++i) {
    var op = plan.operations[i];
    if (op.kind === "color_range") {
      var d = new ActionDescriptor(), labKeys = ["Lmnc", "A   ", "B   "];
      d.putInteger(c("Fzns"), op.fuzziness);
      d.putObject(c("Mnm "), c("LbCl"), color3(op.minimum_lab, labKeys));
      d.putObject(c("Mxm "), c("LbCl"), color3(op.maximum_lab, labKeys));
      act("ClrR", d);
      hasSelection = true;
    } else if (op.kind === "feather") {
      doc.selection.feather(UnitValue(op.radius_px, "px"));
      hasSelection = true;
    } else if (op.kind === "modify") {
      var radius = UnitValue(op.radius_px, "px");
      if (op.mode === "expand") doc.selection.expand(radius);
      else if (op.mode === "contract") doc.selection.contract(radius);
      else if (op.mode === "border") doc.selection.border(radius);
      else doc.selection.smooth(radius);
      hasSelection = true;
    } else if (op.kind === "vector_mask") {
      chooseLayer(doc, op.layer_name);
      named(doc.pathItems, op.path_name, false);
      var d = new ActionDescriptor(), kind = new ActionReference(), at = new ActionReference(), path = new ActionReference();
      kind.putClass(c("Path"));
      at.putEnumerated(c("Path"), c("Path"), s("vectorMask"));
      path.putName(c("Path"), op.path_name);
      d.putReference(c("null"), kind); d.putReference(c("At  "), at); d.putReference(c("Usng"), path);
      act("Mk  ", d);
      maskLayers.push(op.layer_name);
    } else {
      doc.selection.load(named(doc.channels, op.channel_name, false), combine[op.kind]);
      hasSelection = true;
    }
  }
  var channelName = null;
  if (hasSelection) {
    unused(doc.channels, plan.selection_channel, false);
    var alpha = doc.channels.add();
    alpha.name = plan.selection_channel;
    doc.selection.store(alpha, SelectionType.REPLACE);
    doc.activeChannels = doc.componentChannels;
    channelName = alpha.name;
  }
  return { selection_channel: channelName, vector_mask_layers: maskLayers };
}
function readback(doc, edit) {
  if (edit.selection_channel) named(doc.channels, edit.selection_channel, false);
  for (var i = 0; i < edit.vector_mask_layers.length; ++i) {
    chooseLayer(doc, edit.vector_mask_layers[i]);
    var flag = s("hasVectorMask");
    var state = executeActionGet(current("layer", "hasVectorMask"));
    if (!state.hasKey(flag) || !state.getBoolean(flag)) throw new Error("Vector mask was lost on reopening");
  }
  return edit;
}
`;

const adjustmentJsx = String.raw`
function channelReference(value) {
  var ids = { composite: "Cmps", red: "Rd  ", green: "Grn ", blue: "Bl  " };
  var ref = new ActionReference();
  ref.putEnumerated(c("Chnl"), c("Chnl"), c(ids[value]));
  return ref;
}
function singleItem(type, object) {
  var items = new ActionList();
  items.putObject(type, object);
  return items;
}
function gradientStop(stop) {
  var d = new ActionDescriptor();
  d.putObject(c("Clr "), c("RGBC"), color3(stop.rgb, ["Rd  ", "Grn ", "Bl  "]));
  d.putEnumerated(c("Type"), c("Clry"), c("UsrS"));
  d.putInteger(c("Lctn"), Math.round(stop.position * 4096 / 100));
  d.putInteger(c("Mdpn"), 50);
  return d;
}
function nativeAdjustment(a) {
  var desc = new ActionDescriptor(), type = null, i;
  if (a.kind === "curves") {
    type = c("Crvs");
    var curve = new ActionDescriptor(), points = new ActionList();
    curve.putReference(c("Chnl"), channelReference(a.channel));
    for (i = 0; i < a.points.length; ++i) {
      var point = new ActionDescriptor();
      point.putDouble(c("Hrzn"), a.points[i][0]); point.putDouble(c("Vrtc"), a.points[i][1]);
      points.putObject(c("Pnt "), point);
    }
    curve.putList(c("Crv "), points);
    desc.putList(c("Adjs"), singleItem(c("CrvA"), curve));
  } else if (a.kind === "levels") {
    type = c("Lvls");
    var levels = new ActionDescriptor();
    levels.putReference(c("Chnl"), channelReference(a.channel));
    levels.putList(c("Inpt"), integers(a.input)); levels.putDouble(c("Gmm "), a.gamma);
    levels.putList(c("Otpt"), integers(a.output));
    desc.putList(c("Adjs"), singleItem(c("LvlA"), levels));
  } else if (a.kind === "hue_saturation") {
    type = c("HStr");
    var hue = new ActionDescriptor();
    hue.putInteger(c("H   "), a.hue); hue.putInteger(c("Strt"), a.saturation); hue.putInteger(c("Lght"), a.lightness);
    desc.putBoolean(c("Clrz"), false); desc.putList(c("Adjs"), singleItem(c("Hst2"), hue));
  } else if (a.kind === "color_balance") {
    type = c("ClrB");
    desc.putList(c("ShdL"), integers(a.shadows)); desc.putList(c("MdtL"), integers(a.midtones));
    desc.putList(c("HghL"), integers(a.highlights)); desc.putBoolean(c("PrsL"), a.preserve_luminosity);
  } else if (a.kind === "selective_color") {
    type = c("SlcC");
    var ids = { reds: "Rds ", yellows: "Ylws", greens: "Grns", cyans: "Cyns", blues: "Bls ",
      magentas: "Mgnt", whites: "Whts", neutrals: "Ntrl", blacks: "Blks" }, colors = new ActionList();
    desc.putEnumerated(c("Mthd"), c("Mthd"), c(a.method === "relative" ? "Rltv" : "Absl"));
    for (i = 0; i < a.colors.length; ++i) {
      var color = a.colors[i], entry = new ActionDescriptor();
      entry.putEnumerated(c("Clrs"), c("Clrs"), c(ids[color.range]));
      entry.putUnitDouble(c("Cyn "), c("#Prc"), color.cyan);
      entry.putUnitDouble(c("Mgnt"), c("#Prc"), color.magenta);
      entry.putUnitDouble(c("Ylw "), c("#Prc"), color.yellow);
      entry.putUnitDouble(c("Blck"), c("#Prc"), color.black);
      colors.putObject(c("Clrc"), entry);
    }
    desc.putList(c("Clrs"), colors);
  } else if (a.kind === "gradient_map") {
    type = c("GdMp");
    var gradient = new ActionDescriptor(), colors = new ActionList(), transparency = new ActionList();
    gradient.putString(c("Nm  "), a.name);
    gradient.putEnumerated(c("GrdF"), c("GrdF"), c("CstS")); gradient.putDouble(c("Intr"), 4096);
    for (i = 0; i < a.stops.length; ++i) colors.putObject(c("Clrt"), gradientStop(a.stops[i]));
    for (i = 0; i <= 4096; i += 4096) {
      var stop = new ActionDescriptor();
      stop.putUnitDouble(c("Opct"), c("#Prc"), 100); stop.putInteger(c("Lctn"), i); stop.putInteger(c("Mdpn"), 50);
      transparency.putObject(c("TrnS"), stop);
    }
    gradient.putList(c("Clrs"), colors); gradient.putList(c("Trns"), transparency);
    desc.putObject(c("Grad"), c("Grdn"), gradient);
    desc.putBoolean(c("Rvrs"), a.reverse); desc.putBoolean(c("Dthr"), a.dither);
  } else {
    type = s("colorLookup");
    desc.putEnumerated(s("lookupType"), s("colorLookupType"), s("3DLUT"));
    desc.putEnumerated(s("LUTFormat"), s("LUTFormatType"), s("LUTFormatCUBE"));
    desc.putString(s("LUT3DFileName"), a.lut_name);
    desc.putData(s("LUT3DFileData"), binary(a.lut_path));
  }
  var kind = new ActionReference(), make = new ActionDescriptor(), layer = new ActionDescriptor();
  kind.putClass(s("adjustmentLayer"));
  layer.putString(s("name"), a.name); layer.putObject(s("type"), type, desc);
  make.putReference(s("null"), kind); make.putObject(s("using"), s("adjustmentLayer"), layer);
  run("make", make);
  return type;
}
function edit(doc) {
  var expected = [];
  for (var i = 0; i < plan.adjustments.length; ++i) {
    var adjustment = plan.adjustments[i];
    unused(doc.layers, adjustment.name, true);
    var type = nativeAdjustment(adjustment);
    doc.activeLayer.name = adjustment.name;
    expected.push({ name: adjustment.name, class_id: type, kind: adjustment.kind });
  }
  return { layers: expected };
}
function readback(doc, edit) {
  for (var i = 0; i < edit.layers.length; ++i) {
    var layer = edit.layers[i], key = s("adjustment");
    chooseLayer(doc, layer.name);
    var list = executeActionGet(current("layer", "adjustment")).getList(key);
    if (!list.count || list.getObjectType(0) !== layer.class_id) throw new Error("Adjustment layer was lost on reopening");
  }
  return edit;
}
`;

const warpJsx = String.raw`
function smartDetails() {
  var key = s("smartObjectMore"), filters = s("filterFX"), warp = s("nonAffineTransform");
  var descriptor = executeActionGet(current("layer", "smartObjectMore")).getObjectValue(key);
  var values = [], coordinates = descriptor.hasKey(warp) ? descriptor.getList(warp) : null;
  if (coordinates) for (var i = 0; i < coordinates.count; ++i) values.push(coordinates.getDouble(i));
  return { filters: descriptor.hasKey(filters) ? descriptor.getList(filters).count : 0, warp: values };
}
function vertices(points) {
  var vertices = new ActionList();
  for (var i = 0; i < points.length; ++i) {
    var point = new ActionDescriptor();
    point.putUnitDouble(s("horizontal"), c("#Pxl"), points[i][0]);
    point.putUnitDouble(s("vertical"), c("#Pxl"), points[i][1]);
    vertices.putObject(s("point"), point);
  }
  return vertices;
}
function edit(doc) {
  var layer = chooseLayer(doc, plan.layer_name);
  if (layer.kind !== LayerKind.SMARTOBJECT) run("newPlacedLayer", new ActionDescriptor());
  if (doc.activeLayer.kind !== LayerKind.SMARTOBJECT) throw new Error("A Smart Object is required");
  doc.activeLayer.name = plan.layer_name;
  var before = smartDetails(), desc = new ActionDescriptor(), perspective = plan.operation === "perspective_warp";
  if (perspective) {
    var corners = new ActionDescriptor(), quads = new ActionList();
    corners.putList(s("indices"), integers([0, 1, 2, 3]));
    quads.putObject(s("perspectiveWarpQuad"), corners);
    desc.putEnumerated(s("mode"), s("perspectiveWarpMode"), s("warp"));
    desc.putList(s("vertices"), vertices(plan.source_quad));
    desc.putList(s("warpedVertices"), vertices(plan.target_quad));
    desc.putList(s("quads"), quads);
    run("perspectiveWarpTransform", desc);
  } else if (plan.operation === "displace") {
    desc.putInteger(c("HrzS"), plan.horizontal_scale); desc.putInteger(c("VrtS"), plan.vertical_scale);
    desc.putEnumerated(c("DspM"), c("DspM"), c(plan.map_fit === "tile" ? "Tile" : "StrF"));
    desc.putEnumerated(c("UndA"), c("UndA"), c(plan.edges === "wrap_around" ? "WrpA" : "RptE"));
    desc.putPath(c("DspF"), new File(plan.map_path));
    act("Dspl", desc);
  } else {
    desc.putData(s("liquifyMesh"), binary(plan.mesh_path));
    run("liquify", desc);
  }
  var after = smartDetails();
  if (doc.activeLayer.kind !== LayerKind.SMARTOBJECT ||
      (after.filters <= before.filters && (!perspective || !after.warp.length || json(after.warp) === json(before.warp)))) {
    throw new Error("No editable Smart Filter or transform was read back");
  }
  return { smart_object: true, editable_state: after };
}
function readback(doc, edit) {
  if (chooseLayer(doc, plan.layer_name).kind !== LayerKind.SMARTOBJECT) throw new Error("Expected reopened Smart Object");
  var after = smartDetails();
  if (json(after) !== json(edit.editable_state)) throw new Error("Editable warp or filter changed on reopening");
  return after;
}
`;

const stackJsx = String.raw`
function layerId() { return executeActionGet(current("layer", "layerID")).getInteger(s("layerID")); }
function selectId(id, add) {
  var desc = new ActionDescriptor(), layer = new ActionReference();
  layer.putIdentifier(s("layer"), id);
  desc.putReference(s("null"), layer); desc.putBoolean(s("makeVisible"), false);
  if (add) desc.putEnumerated(s("selectionModifier"), s("selectionModifierType"), s("addToSelection"));
  run("select", desc);
}
function imageStack(doc) {
  var modes = { mean: "avrg", median: "medn", maximum: "maxx", minimum: "minn" };
  var inputs = [plan.source_path].concat(plan.inputs), ids = [], full = rect(doc);
  unused(doc.layers, plan.layer_name, true);
  for (var i = 0; i < inputs.length; ++i) {
    var image = useFile(inputs[i], function (input) {
      return { size: rect(input), bits: String(input.bitsPerChannel), mode: String(input.mode), ppi: input.resolution };
    });
    if (json(full) !== json(image.size) || String(doc.bitsPerChannel) !== image.bits ||
        String(doc.mode) !== image.mode || Math.abs(doc.resolution - image.ppi) > 0.001) {
      throw new Error("Use aligned stack sources with identical dimensions, resolution, mode and bit depth");
    }
    var desc = new ActionDescriptor();
    desc.putPath(s("null"), new File(inputs[i]));
    desc.putEnumerated(c("FTcs"), c("QCSt"), c("Qcsa"));
    run("placeEvent", desc);
    ids.push(layerId());
  }
  if (ids.length < 2) throw new Error("An image stack requires at least two placed layers");
  app.activeDocument = doc;
  for (var i = 0; i < ids.length; ++i) selectId(ids[i], i > 0);
  var selected = executeActionGet(current("document", "targetLayersIDs")).getList(s("targetLayersIDs"));
  var selectedIds = {};
  for (var j = 0; j < selected.count; ++j) selectedIds[selected.getReference(j).getIdentifier()] = true;
  if (selected.count !== ids.length) throw new Error("Image stack selection has an unexpected layer count");
  for (var k = 0; k < ids.length; ++k) {
    if (!selectedIds[ids[k]]) throw new Error("Image stack layer is missing from the selection: " + ids[k]);
  }
  run("newPlacedLayer", new ActionDescriptor());
  if (doc.activeLayer.kind !== LayerKind.SMARTOBJECT) throw new Error("Stack did not produce a Smart Object");
  doc.activeLayer.name = plan.layer_name;
  var labels = { mean: "Mean", median: "Median", maximum: "Maximum", minimum: "Minimum" };
  var mode = new ActionDescriptor();
  mode.putString(c("Nm  "), labels[plan.mode]);
  mode.putClass(s("imageStackPlugin"), c(modes[plan.mode]));
  run("applyImageStackPluginRenderer", mode);
  return { inputs: ids.length, mode: plan.mode, stack_layer: plan.layer_name };
}
function actionSets() {
  var names = [];
  for (var i = 1; i <= 1000; ++i) {
    var ref = new ActionReference(); ref.putIndex(s("actionSet"), i);
    try { names.push(executeActionGet(ref).getString(s("name"))); }
    catch (end) { return names; }
  }
  throw new Error("Too many loaded Action sets to safely inspect");
}
function eventId(metadata) {
  var key = s("eventID");
  if (metadata.hasKey(key) && metadata.getType(key) === DescValueType.INTEGERTYPE) return metadata.getInteger(key);
  if (metadata.hasKey(key) && metadata.getType(key) === DescValueType.ENUMERATEDTYPE) return metadata.getEnumerationValue(key);
  throw new Error("Action command identity is unavailable; use a typed edit recipe");
}
function safeAction(doc) {
  var prior = actionSets();
  if (plan.action_path) {
    for (var i = 0; i < prior.length; ++i) {
      if (prior[i] === plan.action_set) throw new Error("Unload the matching set before importing its verified ATN");
    }
  }
  try {
    if (plan.action_path) app.load(new File(plan.action_path));
    var sets = actionSets(), setIndex = 0;
    if (plan.action_path && (sets.length !== prior.length + 1 || sets[sets.length - 1] !== plan.action_set)) {
      throw new Error("The ATN must append exactly the named set");
    }
    for (var i = 0; i < sets.length; ++i) {
      if (sets[i] !== plan.action_set) continue;
      if (setIndex) throw new Error("Action set name is ambiguous");
      setIndex = i + 1;
    }
    if (!setIndex) throw new Error("The requested Action set is not loaded");
    var setRef = new ActionReference(); setRef.putIndex(s("actionSet"), setIndex);
    var count = executeActionGet(setRef).getInteger(s("numberOfChildren")), actionIndex = 0, commands = 0;
    for (var i = 1; i <= count; ++i) {
      var actionRef = new ActionReference();
      actionRef.putIndex(s("action"), i); actionRef.putIndex(s("actionSet"), setIndex);
      var action = executeActionGet(actionRef);
      if (action.getString(s("name")) !== plan.action_name) continue;
      if (actionIndex) throw new Error("Action name is ambiguous");
      actionIndex = i; commands = action.getInteger(s("numberOfChildren"));
    }
    if (!actionIndex || commands < 1 || commands > 100) throw new Error("Expected a nonempty named Action of at most 100 commands");
    var allowed = [c("Invr"), c("Dstt"), c("Ngtv"), c("Lvls"), c("Crvs"), c("HStr"), c("ClrB"), c("SlcC")];
    for (var i = 1; i <= commands; ++i) {
      var ref = new ActionReference();
      ref.putIndex(s("command"), i); ref.putIndex(s("action"), actionIndex); ref.putIndex(s("actionSet"), setIndex);
      var event = eventId(executeActionGet(ref)), safe = false;
      for (var j = 0; j < allowed.length; ++j) if (event === allowed[j]) safe = true;
      if (!safe) throw new Error("Action contains an opaque, automation or filesystem command");
    }
    app.activeDocument = doc;
    app.doAction(plan.action_name, plan.action_set);
    if (app.activeDocument !== doc) throw new Error("Action departed from the work copy");
    return { action_set: plan.action_set, action_name: plan.action_name, inspected_commands: commands };
  } finally {
    if (plan.action_path) {
      var loaded = actionSets();
      for (var i = loaded.length; i > prior.length; --i) {
        var ref = new ActionReference(), desc = new ActionDescriptor();
        ref.putIndex(s("actionSet"), i); desc.putReference(s("null"), ref); run("delete", desc);
      }
    }
  }
}
function edit(doc) { return plan.operation === "focus_median_stack" ? imageStack(doc) : safeAction(doc); }
function readback(doc, edit) {
  if (edit.stack_layer && chooseLayer(doc, edit.stack_layer).kind !== LayerKind.SMARTOBJECT) {
    throw new Error("Editable image stack was lost on reopening");
  }
  return { layers: doc.layers.length, stack_layer: edit.stack_layer || null };
}
`;

const timelineJsx = String.raw`
function frameCount() {
  var key = s("animationFrameCount");
  return executeActionGet(current("document", "animationFrameCount")).getInteger(key);
}
function selectFrame(index) {
  var ref = new ActionReference(), d = new ActionDescriptor();
  ref.putIndex(s("animationFrameClass"), index);
  d.putReference(s("null"), ref); run("select", d);
}
function frames(doc) {
  run("makeFrameAnimation", new ActionDescriptor());
  if (frameCount() !== 1) throw new Error("Frame initialization requires a single starting frame");
  for (var i = 0; i < plan.frames.length; ++i) {
    if (i > 0) {
      var frame = new ActionReference(), make = new ActionDescriptor();
      frame.putClass(s("animationFrameClass")); make.putReference(s("null"), frame);
      run("make", make);
    }
    selectFrame(i + 1);
    var info = new ActionDescriptor(), spec = plan.frames[i];
    info.putDouble(s("animationFrameDelay"), spec.delay_s);
    setValue(current("animationFrameClass"), "animationFrameClass", info);
    if (spec.visible_layers) {
      // Visibility is an explicit per-frame recipe for top-level layers.
      for (var j = 0; j < spec.visible_layers.length; ++j) named(doc.layers, spec.visible_layers[j], false);
      for (var j = 0; j < doc.layers.length; ++j) {
        var visible = false;
        for (var k = 0; k < spec.visible_layers.length; ++k) {
          if (doc.layers[j].name === spec.visible_layers[k]) visible = true;
        }
        doc.layers[j].visible = visible;
      }
    }
  }
  selectFrame(1);
  if (frameCount() !== plan.frames.length) throw new Error("Frame count does not match the recipe");
  return { frames: plan.frames.length };
}
function movePlayhead(frame) {
  var time = new ActionDescriptor();
  time.putInteger(s("seconds"), 0); time.putInteger(s("frame"), frame);
  time.putDouble(s("frameRate"), plan.frame_rate);
  setValue(current("timeline", "time"), "timecode", time);
}
function opacityTrack(property) {
  var ref = new ActionReference();
  if (property) ref.putProperty(s("property"), s(property));
  ref.putEnumerated(s("animationTrack"), s("animationTrack"), s("opacityTrack"));
  ref.putEnumerated(s("layer"), s("ordinal"), s("targetEnum"));
  return ref;
}
function keyframeCount() {
  var key = s("keyframes");
  return executeActionGet(opacityTrack("keyframes")).getList(key).count;
}
function keyframes(doc) {
  var layer = chooseLayer(doc, plan.layer_name);
  run("makeTimeline", new ActionDescriptor());
  var settings = new ActionDescriptor();
  settings.putDouble(s("frameRate"), plan.frame_rate);
  setValue(current("timeline", "documentTimelineSettings"), "documentTimelineSettings", settings);
  for (var i = 0; i < plan.keyframes.length; ++i) {
    var key = plan.keyframes[i];
    movePlayhead(key.frame);
    layer.opacity = key.opacity;
    var desc = new ActionDescriptor(), value = new ActionReference();
    value.putClass(s("animationKey"));
    desc.putReference(s("null"), value);
    desc.putReference(s("at"), opacityTrack());
    run("make", desc);
  }
  if (keyframeCount() !== plan.keyframes.length) throw new Error("Opacity keyframes could not be read back");
  return { keyframes: plan.keyframes.length, layer_name: plan.layer_name };
}
function pathPoint(coords) { return [coords[0], coords[1]]; }
function makePath(doc) {
  if (!plan.points) return named(doc.pathItems, plan.path_name, false);
  unused(doc.pathItems, plan.path_name, false);
  var points = [];
  for (var i = 0; i < plan.points.length; ++i) {
    var entry = plan.points[i], anchor = new PathPointInfo();
    anchor.kind = (entry.left || entry.right) ? PointKind.SMOOTHPOINT : PointKind.CORNERPOINT;
    anchor.anchor = pathPoint(entry.anchor);
    anchor.leftDirection = pathPoint(entry.left || entry.anchor);
    anchor.rightDirection = pathPoint(entry.right || entry.anchor);
    points.push(anchor);
  }
  var subpath = new SubPathInfo();
  subpath.closed = plan.closed; subpath.operation = ShapeOperation.SHAPEADD; subpath.entireSubPath = points;
  return doc.pathItems.add(plan.path_name, [subpath]);
}
function currentTool() {
  var group = executeActionGet(current("application", "tool"));
  return group.getEnumerationType(s("tool"));
}
function selectTool(tool) {
  var d = new ActionDescriptor(), ref = new ActionReference();
  ref.putClass(tool); d.putReference(s("null"), ref); run("select", d);
}
function toolOptions() {
  return executeActionGet(current("application", "currentToolOptions")).getObjectValue(s("currentToolOptions"));
}
function applyOptions(options, toolId) {
  var d = new ActionDescriptor(), ref = new ActionReference();
  ref.putClass(toolId || s("paintbrushTool"));
  d.putReference(c("null"), ref);
  d.putObject(c("T   "), s("currentToolOptions"), options);
  run("set", d);
}
function stroke(doc) {
  var path = makePath(doc);
  unused(doc.layers, plan.layer_name, true);
  var layer = doc.artLayers.add();
  layer.name = plan.layer_name; doc.activeLayer = layer;
  var previousTool = currentTool(), foreground = app.foregroundColor, oldBrush = null;
  try {
    selectTool(s("paintbrushTool"));
    oldBrush = toolOptions();
    var options = toolOptions(), tip = options.getObjectValue(s("brush"));
    tip.putUnitDouble(s("diameter"), c("#Pxl"), plan.brush.size_px);
    if (tip.hasKey(s("hardness"))) tip.putUnitDouble(s("hardness"), c("#Prc"), plan.brush.hardness);
    options.putObject(s("brush"), options.getObjectType(s("brush")), tip);
    var opKey = s("opacity"), opIsInt = options.hasKey(opKey) && options.getType(opKey) === DescValueType.INTEGERTYPE;
    if (opIsInt) options.putInteger(opKey, Math.round(plan.brush.opacity));
    else options.putUnitDouble(opKey, c("#Prc"), plan.brush.opacity);
    applyOptions(options);
    var applied = toolOptions(), brush = applied.getObjectValue(s("brush"));
    var actualOpacity = applied.getType(opKey) === DescValueType.INTEGERTYPE
      ? applied.getInteger(opKey) : applied.getUnitDoubleValue(opKey);
    if (Math.abs(brush.getUnitDoubleValue(s("diameter")) - plan.brush.size_px) > 0.5 ||
        (brush.hasKey(s("hardness")) && Math.abs(brush.getUnitDoubleValue(s("hardness")) - plan.brush.hardness) > 0.5) ||
        Math.abs(actualOpacity - plan.brush.opacity) > 1) {
      throw new Error("Brush settings did not read back");
    }
    var color = new SolidColor();
    color.rgb.red = plan.color[0]; color.rgb.green = plan.color[1]; color.rgb.blue = plan.color[2];
    app.foregroundColor = color;
    path.strokePath(ToolType.BRUSH, false);
  } finally {
    try { if (oldBrush) applyOptions(oldBrush); } catch (e1) {}
    try { selectTool(previousTool); } catch (e2) {}
    app.foregroundColor = foreground;
  }
  return { stroke_layer: plan.layer_name, path_name: path.name, simulated_pressure: false };
}
function edit(doc) {
  if (plan.operation === "initialize_frame_animation") return frames(doc);
  if (plan.operation === "initialize_keyframes") return keyframes(doc);
  return stroke(doc);
}
function readback(doc, edit) {
  if (edit.frames && frameCount() !== edit.frames) throw new Error("Timeline frames were lost on reopening");
  if (edit.keyframes) {
    chooseLayer(doc, edit.layer_name);
    if (keyframeCount() !== edit.keyframes) throw new Error("Timeline keyframes were lost on reopening");
  }
  if (edit.stroke_layer) {
    named(doc.layers, edit.stroke_layer, true);
    named(doc.pathItems, edit.path_name, false);
  }
  return edit;
}
`;

const bodies = { selection: selectionJsx, adjustment: adjustmentJsx, warp: warpJsx, stack: stackJsx, timeline: timelineJsx };
const definitions = {
  photoshop_selection_and_mask_ops: ['selection', selection, 'Refine selections, store alpha channels and attach editable vector masks.'],
  photoshop_adjustment_layers_and_lut: ['adjustment', adjustment, 'Create editable adjustment layers and validate color metadata before loading a 3D LUT.'],
  photoshop_warp_and_displace: ['warp', warp, 'Apply perspective, displacement or Liquify to a Smart Object in a new copy.'],
  photoshop_stack_actions_and_batch: ['stack', stack, 'Build an editable image stack, replay an inspected Action or validate a CSV batch.'],
  photoshop_timeline_and_stroke_handoff: ['timeline', timeline, 'Initialize editable frames or keyframes, stroke a path or hand off pressure work.'],
};

function literal(value) {
  return JSON.stringify(value).replace(/[\u2028\u2029]/g, ch => '\\u' + ch.charCodeAt(0).toString(16));
}

function buildJsx(kind, plan, destination) {
  return ['(function () {',
    'var plan = ' + literal(plan) + ';',
    'var destination = new File(' + literal(destination.replaceAll('\\', '/')) + ');',
    jsxHelpers, bodies[kind], String.raw`
var settings = { dialogs: app.displayDialogs, units: app.preferences.rulerUnits };
var slot = "__creativeTailHistory", changed = null, copy = null, reopened = null;
if ($.global[slot] !== undefined) throw new Error("A Photoshop history transaction is already in use");
if (destination.exists) throw new Error("The work-copy destination already exists");
try {
  app.displayDialogs = DialogModes.NO; app.preferences.rulerUnits = Units.PIXELS;
  copy = useFile(plan.source_path, function (source) { return source.duplicate(); });
  app.activeDocument = copy;
  var editErr = null;
  $.global[slot] = function () { try { changed = edit(copy); } catch (e) { editErr = e; } };
  copy.suspendHistory("Creative Studio: editable work copy", "$.global.__creativeTailHistory()");
  if (editErr) throw editErr;
  if (!changed) throw new Error("Native edit receipt is missing");
  saveCopy(copy, destination);
  copy.close(SaveOptions.DONOTSAVECHANGES); copy = null;
  reopened = app.open(destination);
  var verified = readback(reopened, changed);
  return json({ok: true, edit: changed, reopen: {size: rect(reopened), "native": verified}});
} finally {
  delete $.global[slot];
  try {
    if (reopened) reopened.close(SaveOptions.DONOTSAVECHANGES);
    if (copy) copy.close(SaveOptions.DONOTSAVECHANGES);
  } finally {
    app.displayDialogs = settings.dialogs; app.preferences.rulerUnits = settings.units;
  }
}
})();`].join('\n');
}

function removeWorkFiles(directory, created) {
  for (const path of created) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) unlinkSync(path);
  }
  rmdirSync(directory);
}

async function executeRecipe(transport, kind, args) {
  if (args.operation === 'csv_batch_plan') return csvBatch(args);
  const { plan, inputs, dependencies, dry_run, timeout_ms } = await planRecipe(kind, args);
  if (plan.operation === 'human_handoff') {
    return { ok: true, dry_run, execution: 'human_handoff', human_handoff_manifest: {
      source_path: plan.source_path, source_sha256: await digest(plan.source_path), work_copy_path: plan.output_path ?? null,
      layer_name: plan.layer_name, brush: plan.brush, brush_suggestion: 'round_pressure_sensitive_tip',
      handoff_point: 'paint_pressure_strokes_on_named_layer_in_work_copy',
      native_pressure_strokes_created: false,
    } };
  }
  if (dry_run) {
    const generated_jsx = buildJsx(kind, plan, plan.output_path);
    return { ok: true, dry_run, execution: 'fixed_template', validated_input: plan, generated_jsx,
      generated_jsx_bytes: Buffer.byteLength(generated_jsx), reopen_checks: checks[kind] };
  }
  const sourceHashes = new Map(await Promise.all([...new Set(inputs)].map(async path => [path, await digest(path)])));
  const directory = mkdtempSync(join(dirname(plan.output_path), '.photoshop-tail-'));
  const staged = assertSafeNewOutput(inputs, join(directory, 'work' + extname(plan.output_path).toLowerCase()));
  const created = [staged];
  let reconcile = false;
  try {
    for (const [i, { object, key, sha256 }] of dependencies.entries()) {
      const original = object[key];
      const asset = assertSafeNewOutput(inputs, join(directory, 'input-' + i + extname(original)));
      created.push(asset);
      copyFileSync(original, asset, constants.COPYFILE_EXCL);
      if (await digest(asset) !== (sha256 ?? sourceHashes.get(original))) {
        throw issue('ASSET_CHANGED_DURING_COPY', 'The verified recipe dependency changed');
      }
      object[key] = asset;
    }
    let response;
    try {
      response = await transport.execute(buildJsx(kind, plan, staged), timeout_ms);
    } catch (error) {
      reconcile = Boolean(error.dispatched && !error.outcomeKnown) || /Script execution timeout/.test(error.message);
      if (reconcile) error.staged_path = staged;
      throw error;
    }
    const result = typeof response === 'string' ? JSON.parse(response) : response;
    if (result?.ok !== true || !result.edit || !result.reopen?.native ||
        !lstatSync(staged).isFile() || inputs.some(input => sameFileIdentity(input, staged))) {
      throw issue('PHOTOSHOP_REOPEN_REQUIRED', 'Expected a distinct saved copy and native reopen receipt');
    }
    for (const [path, before] of sourceHashes) {
      if (await digest(path) !== before) throw issue('SOURCE_HASH_MISMATCH', 'A protected input changed during the edit');
    }
    const output = newPsd(inputs, plan.output_path);
    copyFileSync(staged, output, constants.COPYFILE_EXCL);
    return { ...result, output_path: output, sha256: await digest(output),
      source_hashes: Object.fromEntries(sourceHashes), reopen_checks: checks[kind] };
  } finally {
    if (!reconcile) removeWorkFiles(directory, created);
  }
}

export function registerPhotoshopTailTools(registry, transport) {
  for (const [command, [kind, schema, description]] of Object.entries(definitions)) {
    const inputSchema = { type: 'object', ...z.toJSONSchema(schema, { io: 'input', target: 'draft-7' }) };
    registry.register(command, {
      tool: { name: command, description, inputSchema },
      async handler(input = {}) {
        let payload;
        try {
          payload = { command, ...await executeRecipe(transport, kind, schema.parse(input)) };
        } catch (error) {
          payload = { ok: false, command, error: error.message, ...(error.code ? { code: error.code } : {}),
            ...(error.staged_path ? { staged_path: error.staged_path } : {}) };
        }
        return { structuredContent: payload, content: [{ type: 'text', text: JSON.stringify(payload) }],
          ...(payload.ok ? {} : { isError: true }) };
      },
    });
  }
  return Object.keys(definitions);
}

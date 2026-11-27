import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Script } from 'node:vm';
import { appPids, callTool, closeGui, createLiveDir, offlineEnv, pythonCommand, root, waitFor, withMcp } from '../core/benchmark-mcp-surface.mjs';
import { DEFAULT_PHOTOSHOP_PATH, PhotoshopNativeJsxTransport, probePhotoshopIdentity } from '../photoshop-jsx-transport.mjs';

const width = 192;
const height = 144;
const layer = 'Phase 4 Pixels';
const textLayer = 'Phase 4 Typography';
const pathName = 'Phase 4 Bezier';
const polygon = [[20, 24], [150, 24], [150, 120], [20, 120]];
const contract = (depth, iccHash) => ({
  reference_domain: 'display_referred', primaries: 'bt709', white_point: 'd65',
  transfer_function: 'srgb', matrix_coefficients: 'rgb', code_range: 'full',
  bit_depth: depth, chroma_subsampling: 'rgb', alpha_mode: 'none', icc_profile_sha256: iccHash,
  ocio_config_sha256: null, input_transform: null, output_transform: null, luts: [],
});

const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const jsxValue = value => JSON.stringify(value).replace(/[\u2028\u2029]/g,
  character => '\\u' + character.charCodeAt(0).toString(16));
const samePath = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
const python = (args, input) => execFileSync(pythonCommand(), args,
  { cwd: root, input, env: offlineEnv(), encoding: 'utf8', windowsHide: true, timeout: 45000 });

function jobs(out, color = contract(16, null), lutSha) {
  const file = (name, suffix = '.psd') => join(out, name + suffix);
  const lut = file('look', '.cube');
  const lookupContract = lutSha ? { ...color, luts: [
    { path: lut, input_space: 'sRGB', output_space: 'sRGB', sha256: lutSha },
  ] } : undefined;
  const make = (id, name, depth, parameters, expected) => {
    const source_path = file('source-' + depth);
    return { id, name: 'photoshop_' + name, depth, parameters: {
      source_path, output_path: file(id), dry_run: false, timeout_ms: 90000, ...parameters,
    }, expected };
  };
  return [
    { id: 'P02', name: 'ExtendScript', depth: 8, native: true,
      parameters: { source_path: file('source-8'), output_path: file('P02') },
      expected: { group: 'Phase 4 Group', clipped_layer: 'Phase 4 Multiply' } },
    make('P03', 'blend_if_and_styles', 8, { layer_name: layer,
      blend_if: [{ channel: 'gray', this_layer: [10, 35, 220, 250], underlying: [0, 0, 250, 255] }],
      styles: { stroke: { color: [20, 40, 100], opacity: 75, size: 4, position: 'inside' } } },
    { blend: true, style: true }),
    make('P04', 'selection_and_mask_ops', 16, { selection_channel: 'Phase 4 Selection',
      operations: [{ kind: 'color_range', minimum_lab: [20, -45, -45], maximum_lab: [82, 45, 45], fuzziness: 70 },
        { kind: 'feather', radius_px: 1.5 }] }, { channel: 'Phase 4 Selection' }),
    make('P06', 'adjustment_layers_and_lut', 16, { adjustments: [
      { kind: 'curves', name: 'Phase 4 Curve', channel: 'composite', points: [[0, 0], [128, 140], [255, 255]] },
      { kind: 'color_lookup', name: 'Phase 4 Lookup', lut_path: lut, color_contract: lookupContract },
    ] }, { layers: ['Phase 4 Curve', 'Phase 4 Lookup'] }),
    make('P07', 'acr_smart_filter', 16, { layer_name: layer, adjustments: { exposure: 0.2, clarity: 8 } },
      { acr: { Ex12: 0.2, Cl12: 8 } }),
    make('P10-perspective', 'warp_and_displace', 8, { layer_name: layer, operation: 'perspective_warp',
      source_quad: polygon, target_quad: [[18, 31], [145, 20], [154, 117], [22, 126]] }, {}),
    make('P10-displace', 'warp_and_displace', 8, { layer_name: layer, operation: 'displace',
      map_path: file('displacement'), horizontal_scale: 3, vertical_scale: 4 }, {}),
    make('P11-P12', 'vector_path_and_typography', 8, { path: { name: pathName,
      components: [{ points: polygon.map(anchor => ({ anchor })) }] },
    typography: { name: textLayer, content: '相机 · Phase 4', font: 'MicrosoftYaHei',
      direction: 'horizontal', size_pt: 8, origin: [25, 20], width_px: 145, height_px: 46 } },
    { path: pathName, points: 4, text: '相机 · Phase 4' }),
    make('P13', 'luminosity_masks_and_channels', 16, { masks: ['Lights_1', 'Darks_1'],
      channel_prefix: 'Phase4_' }, { channel: 'Phase4_Lights_1' }),
    make('P14', 'color_preflight_and_print', 16, { operation: 'inspect', format: 'psd', color_contract: color },
      { dpi: 300 }),
    make('P15-stack', 'stack_actions_and_batch', 8, { operation: 'focus_median_stack', mode: 'median',
      layer_name: 'Phase 4 Median', inputs: [file('stack-b'), file('stack-c')] },
    { layers: ['Phase 4 Median'] }),
    { id: 'P15-csv', name: 'photoshop_stack_actions_and_batch',
      parameters: { operation: 'csv_batch_plan', csv_path: file('batch', '.csv'), dry_run: true } },
    make('P16', 'timeline_and_stroke_handoff', 8, { operation: 'stroke_path', layer_name: 'Phase 4 Stroke Layer',
      path_name: 'Phase 4 Stroke', points: [{ anchor: [30, 65] }, { anchor: [155, 79] }],
      brush: { size_px: 5, hardness: 90, opacity: 80 }, color: [249, 164, 51] }, {}),
  ];
}

const createRasters = [
  'from pathlib import Path',
  'import sys, numpy as np, tifffile',
  'from PIL import Image, ImageCms',
  'out = Path(sys.argv[1]); h, w = map(int, sys.argv[2:])',
  'icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()',
  '(out / "srgb.icc").write_bytes(icc)',
  'y, x = np.indices((h,w))',
  'for i, name in enumerate(("source-8", "source-16", "displacement", "stack-b", "stack-c")):',
  '    rgb = np.dstack(((x*7 + 13*i) % 232 + 12, (y*5 + 9*i) % 232 + 12, ((x+y)*3) % 232 + 12))',
  '    path = out / (name + ".tif")',
  '    if name == "source-16":',
  '        tifffile.imwrite(path, (rgb*257 + x[:,:,None]%17).astype(np.uint16), photometric="rgb",',
  '                        resolution=(300,300), resolutionunit="INCH", extratags=[(34675,"B",len(icc),icc,False)])',
  '    else:',
  '        Image.fromarray(rgb.astype(np.uint8)).save(path, dpi=(300,300), icc_profile=icc)',
].join('\n');

const fixedNative = String.raw`
var prior = app.documents.length > 0 ? app.activeDocument : null, dialogs = app.displayDialogs, doc = null;
var source = new File(plan.source), target = new File(plan.target);
function id(name) { return stringIDToTypeID(name); }
function activeLayer() {
  var ref = new ActionReference();
  ref.putEnumerated(id("layer"), id("ordinal"), id("targetEnum"));
  return executeActionGet(ref);
}
function savePsd(doc) {
  var psd = new PhotoshopSaveOptions();
  psd.layers = true; psd.embedColorProfile = true;
  doc.saveAs(target, psd, true, Extension.LOWERCASE);
}
function quote(value) {
  return '"' + value.replace(/[\x00-\x1f"\\\u2028\u2029]/g, function(ch) {
    return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
  }) + '"';
}
function numericParameter(desc, key, depth) {
  if (depth > 6) return null;
  if (desc.hasKey(key)) {
    var type = desc.getType(key);
    if (type === DescValueType.DOUBLETYPE) return desc.getDouble(key);
    if (type === DescValueType.INTEGERTYPE) return desc.getInteger(key);
  }
  for (var i = 0; i < desc.count; ++i) {
    var inner = desc.getKey(i), value = null;
    if (desc.getType(inner) === DescValueType.OBJECTTYPE) value = numericParameter(desc.getObjectValue(inner), key, depth + 1);
    if (desc.getType(inner) === DescValueType.LISTTYPE) {
      var list = desc.getList(inner);
      for (var j = 0; j < list.count && value === null; ++j) {
        if (list.getType(j) === DescValueType.OBJECTTYPE) value = numericParameter(list.getObjectValue(j), key, depth + 1);
      }
    }
    if (value !== null) return value;
  }
  return null;
}
try {
  app.displayDialogs = DialogModes.NO;
  if (!/^26[.]8(?:[.]|$)/.test(String(app.version))) throw new Error("Expected Photoshop 26.8");
  if (target.exists) throw new Error("Refusing to overwrite the run output");
  doc = app.open(source);
  if (plan.prepare) {
    doc.activeLayer.duplicate().name = plan.layer;
    savePsd(doc);
    return "prepared";
  }
  if (plan.createGroup) {
    var work = doc.duplicate();
    try {
      app.activeDocument = work;
      var group = work.layerSets.add();
      group.name = plan.expected.group;
      var base = work.artLayers.getByName(plan.layer);
      base.move(group, ElementPlacement.INSIDE);
      var clipped = base.duplicate(base, ElementPlacement.PLACEBEFORE);
      clipped.name = plan.expected.clipped_layer;
      clipped.blendMode = BlendMode.MULTIPLY;
      clipped.grouped = true;
      savePsd(work);
      return "grouped";
    } finally { work.close(SaveOptions.DONOTSAVECHANGES); }
  }
  if (doc.fullName.fsName.toLowerCase() !== source.fsName.toLowerCase()) throw new Error("Reopened PSD path differs");
  var expected = plan.expected, pixel = null, groupProof = "";
  if (expected.group) {
    var group = doc.layerSets.getByName(expected.group);
    var base = group.artLayers.getByName(plan.layer), clipped = group.artLayers.getByName(expected.clipped_layer);
    if (group.layers.length !== 2 || group.layers[0].name !== clipped.name || group.layers[1].name !== base.name ||
        base.grouped || !clipped.grouped || clipped.blendMode != BlendMode.MULTIPLY) {
      throw new Error("Group order, clipping mask or Multiply mode changed after reopening");
    }
    groupProof = ',"group":{"name":' + quote(group.name) + ',"base_layer":' + quote(base.name) +
      ',"clipped_layer":' + quote(clipped.name) + ',"grouped":' + clipped.grouped +
      ',"blend_mode":' + quote(String(clipped.blendMode)) + '}';
  }
  for (var i = 0; i < doc.layers.length; ++i) if (doc.layers[i].name === plan.layer) pixel = doc.layers[i];
  if (expected.blend || expected.style || expected.acr) {
    if (!pixel) throw new Error("Expected pixel layer on reopened PSD");
    doc.activeLayer = pixel;
    var props = activeLayer();
    if (expected.blend) {
      var hasBlend = props.hasKey(id("blendRange"));
      if (!hasBlend) {
        try {
          var jref = new ActionReference();
          jref.putProperty(id("property"), id("json"));
          jref.putEnumerated(id("layer"), id("ordinal"), id("targetEnum"));
          var jtxt = executeActionGet(jref).getString(id("json"));
          hasBlend = jtxt.indexOf('"blendRange"') >= 0 && jtxt.indexOf('"srcBlackMin":10') >= 0;
        } catch (ignoreBlendJson) {}
      }
      if (!hasBlend) throw new Error("Blend If ranges unavailable after reopen");
    }
    if (expected.style && !props.hasKey(id("layerEffects"))) throw new Error("Layer style unavailable after reopen");
    if (expected.acr) {
      if (pixel.kind !== LayerKind.SMARTOBJECT) throw new Error("Editable Smart Object did not persist");
      for (var key in expected.acr) {
        var actual = numericParameter(props, charIDToTypeID(key), 0);
        if (actual === null || Math.abs(actual - expected.acr[key]) > 0.001) {
          throw new Error("Camera Raw parameter not confirmed on reopened Smart Filter: " + key);
        }
      }
    }
  }
  if (expected.channel) doc.channels.getByName(expected.channel);
  if (expected.layers) for (var k = 0; k < expected.layers.length; ++k) doc.layers.getByName(expected.layers[k]);
  if (expected.path) {
    var path = doc.pathItems.getByName(expected.path);
    if (path.subPathItems[0].pathPoints.length !== expected.points || !path.subPathItems[0].closed) {
      throw new Error("Native Bezier path topology changed after reopen");
    }
    if (doc.artLayers.getByName(plan.textLayer).textItem.contents !== expected.text) throw new Error("Text readback differed");
  }
  if (expected.dpi && doc.resolution < expected.dpi - 0.01) throw new Error("Print resolution below minimum");
  var tiff = new TiffSaveOptions();
  tiff.layers = false; tiff.alphaChannels = false; tiff.embedColorProfile = true; tiff.imageCompression = TIFFEncoding.NONE;
  doc.saveAs(target, tiff, true, Extension.LOWERCASE);
  return '{"native":true,"layers":' + doc.layers.length + ',"channels":' + doc.channels.length +
    ',"dpi":' + Number(doc.resolution) + groupProof + '}';
} finally {
  if (doc) doc.close(SaveOptions.DONOTSAVECHANGES);
  if (prior) app.activeDocument = prior;
  app.displayDialogs = dialogs;
}`;

function nativeScript(plan) {
  return '(function () {\nvar plan = ' + jsxValue({ layer, textLayer, ...plan }) + ';\n' + fixedNative + '\n})()';
}

function native(transport, plan) {
  return transport.execute(nativeScript(plan), 90000);
}

async function recipeInputs(out) {
  const lut = join(out, 'look.cube');
  await writeFile(lut, 'TITLE "Phase 4"\n# INPUT_COLORSPACE: sRGB\n# OUTPUT_COLORSPACE: sRGB\nLUT_3D_SIZE 2\n' +
    '0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n', { flag: 'wx' });
  const csv = join(out, 'batch.csv');
  const csvPath = name => '"' + join(out, name).replaceAll('"', '""') + '"';
  await writeFile(csv, 'input_path,output_path\n' + csvPath('source-8.psd') + ',' + csvPath('batch-result.psd') + '\n',
    { flag: 'wx' });
  return { lut, csv };
}

function photoshopMcp(exe, out) {
  const script = "import { startServer } from './scripts/photoshop-mcp-local.mjs';" +
    "await startServer({ photoshopPath: process.env.PHASE4_PS_EXE, state: process.env.PHASE4_PS_TRANSPORT });";
  return { command: process.execPath, args: ['--input-type=module', '--eval', script],
    env: { ...offlineEnv(), APPDATA: join(out, 'appdata'), PHASE4_PS_EXE: exe,
      PHASE4_PS_TRANSPORT: join(out, 'transport'), PHOTOSHOP_MCP_HOME: join(out, 'mcp-home'),
      PHOTOSHOP_INCLUDE_LOCAL_RECIPES: '1', PHOTOSHOP_UXP_BRIDGE_PORT: '0',
      PHOTOSHOP_TOOL_WHITELIST: ['photoshop_get_document_info', 'photoshop_get_state', 'photoshop_reconcile_pending'].join(',') } };
}

async function validatePlans(exe) {
  const temp = await mkdtemp(join(tmpdir(), 'phase4-ps-plan-'));
  try {
    for (const name of ['source-8', 'source-16', 'displacement', 'stack-b', 'stack-c']) {
      await writeFile(join(temp, name + '.psd'), 'Disposable path specimen for offline schema validation\n', { flag: 'wx' });
    }
    const { lut } = await recipeInputs(temp);
    const checks = jobs(temp, contract(16, null), await hash(lut));
    const { process: mcp } = await withMcp(photoshopMcp(exe, temp), async ({ request }) => {
      for (const check of checks) {
        if (check.native) {
          new Script(nativeScript({ createGroup: true, source: check.parameters.source_path,
            target: check.parameters.output_path, expected: check.expected }));
          continue;
        }
        const reply = await callTool(request, check.name, { ...check.parameters, dry_run: true });
        if (reply?.dry_run !== true || (!reply.generated_jsx && reply.execution !== 'plan_only')) {
          throw new Error('Missing offline recipe receipt for ' + check.id);
        }
      }
    });
    if (existsSync(join(temp, 'transport'))) throw new Error('Dry-run unexpectedly created transport state');
    return mcp;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

async function live(exe, out, allowExisting) {
  const existing = await appPids('Photoshop');
  if (existing.length && (!allowExisting || existing.length !== 1)) throw new Error('Photoshop.exe is already running');
  await createLiveDir(out);
  const report = { app: 'photoshop', mode: 'live', started_at: new Date().toISOString(),
    preexisting_pids: existing, jobs: [], source_hashes: {}, passed: false };
  const state = join(out, 'transport');
  const transport = new PhotoshopNativeJsxTransport({ state, photoshopPath: exe });
  let owned;
  try {
    python(['-B', '-X', 'utf8', '-', out, String(height), String(width)], createRasters);
    if (!existing.length) {
      if ((await appPids('Photoshop')).length) throw new Error('Photoshop started during the preflight');
      const launcher = spawn(exe, [], { cwd: dirname(exe), stdio: 'ignore', windowsHide: false });
      await new Promise((done, fail) => { launcher.once('spawn', done); launcher.once('error', fail); });
      owned = launcher.pid;
    }
    let identity;
    await waitFor(async () => Boolean(identity = await probePhotoshopIdentity(exe)), 90000,
      'The selected Photoshop executable did not become ready', 750);
    if (identity.pid !== (owned ?? existing[0])) throw new Error('The Photoshop host PID changed during launch');
    report.host_pid = identity.pid;
    for (const sample of ['source-8', 'source-16', 'displacement', 'stack-b', 'stack-c']) {
      const source = join(out, sample + '.tif');
      const target = join(out, sample + '.psd');
      report.source_hashes[source] = await hash(source);
      await native(transport, { prepare: true, source, target });
      report.source_hashes[target] = await hash(target);
    }
    const color = contract(16, await hash(join(out, 'srgb.icc')));
    const { lut, csv } = await recipeInputs(out);
    report.source_hashes[lut] = await hash(lut);
    report.source_hashes[csv] = await hash(csv);
    const { process: mcp } = await withMcp(photoshopMcp(exe, out), async ({ request }) => {
      for (const job of jobs(out, color, report.source_hashes[lut])) {
        const started = performance.now();
        const item = { work_order: job.id, tool: job.name, ok: false, reopen_verified: false,
          source_unchanged: false, error: null };
        try {
          if (!(await appPids('Photoshop')).includes(identity.pid)) throw new Error('The task host exited');
          const { source_path: source, output_path: output } = job.parameters;
          const response = job.native
            ? await native(transport, { createGroup: true, source, target: output, expected: job.expected })
            : await callTool(request, job.name, job.parameters, 105000);
          if (job.id === 'P15-csv') {
            if (response?.execution !== 'plan_only' || response.jobs?.length !== 1) throw new Error('Missing CSV batch plan');
            item.plan_only = true;
          } else {
            if (!job.native && (!response?.reopen || !samePath(response.output_path, output))) {
              throw new Error('Missing native recipe reopen receipt');
            }
            const tiff = join(out, job.id + '-reopened.tif');
            const proof = await native(transport, { source: output, target: tiff, expected: job.expected });
            const readback = typeof proof === 'string' ? JSON.parse(proof) : proof;
            if (!readback?.native) throw new Error('Published PSD did not reopen');
            item.native_readback = readback;
            const policy = join(out, job.id + '-physical.json');
            await writeFile(policy, JSON.stringify({ name: 'web-srgb', width, height, bit_depth: job.depth }), { flag: 'wx' });
            item.physical = JSON.parse(python(['-B', '-X', 'utf8', 'scripts/core/verify_engine.py',
              'deliverable', tiff, '--profile', policy]));
            item.reopen_verified = Boolean(item.physical?.passed);
            if (!item.reopen_verified) throw new Error('The reopened PSD TIFF did not pass physical verification');
            item.output_sha256 = await hash(output);
          }
          item.ok = true;
        } catch (error) {
          item.error = error.message;
        } finally {
          item.latency_ms = Number((performance.now() - started).toFixed(3));
          const { source_path, map_path, inputs = [] } = job.parameters;
          const tracked = [source_path, map_path, ...inputs, ...(job.id === 'P06' ? [lut] : []),
            ...(job.id === 'P15-csv' ? [csv, join(out, 'source-8.psd')] : [])].filter(Boolean);
          try { item.source_unchanged = (await Promise.all(tracked.map(async path =>
            (await hash(path)) === report.source_hashes[path]))).every(Boolean); }
          catch (error) { item.error ??= error.message; }
          if (!item.source_unchanged) { item.ok = false; item.error ??= 'Input SHA-256 changed'; }
          report.jobs.push(item);
        }
      }
    });
    report.mcp = mcp;
    report.passed = report.jobs.length === jobs(out).length && report.jobs.every(item => item.ok);
  } catch (error) {
    report.error = error.message;
  } finally {
    if (owned) {
      const isRunning = async () => (await appPids('Photoshop')).includes(owned);
      try {
        if (await isRunning()) {
          try {
            await transport.execute(
              '(function(){ try { app.displayDialogs = DialogModes.NO; while (app.documents.length) { app.activeDocument.close(SaveOptions.DONOTSAVECHANGES); } executeAction(charIDToTypeID("quit"), new ActionDescriptor(), DialogModes.NO); } catch (e) {} return "quit"; })()',
              15000
            );
          } catch {}
          try { await waitFor(async () => !(await isRunning()), 30000, 'Photoshop did not exit after quit', 500); }
          catch {
            if (await isRunning()) {
              try { execFileSync('taskkill.exe', ['/PID', String(owned)], { windowsHide: true, timeout: 10000 }); } catch {}
              try { await waitFor(async () => !(await isRunning()), 20000, 'Photoshop did not exit after taskkill', 500); }
              catch { if (await isRunning()) await closeGui('Photoshop', owned); }
            }
          }
        }
      } catch (error) {
        if (await isRunning().catch(() => true)) {
          report.shutdown_error = error.message;
          report.passed = false;
        }
      }
    }
    report.remaining_photoshop_pids = await appPids('Photoshop').catch(() => null);
    report.passed &&= Array.isArray(report.remaining_photoshop_pids) &&
      report.remaining_photoshop_pids.every(pid => existing.includes(pid));
    const times = report.jobs.map(item => item.latency_ms).sort((a, b) => a - b);
    const percentile = p => times.length ? times[Math.max(0, Math.ceil(times.length * p) - 1)] : null;
    report.p50_ms = percentile(0.50);
    report.p95_ms = percentile(0.95);
    report.finished_at = new Date().toISOString();
    await writeFile(join(out, 'live-e2e-photoshop.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  return report.passed;
}

async function main() {
  const { values } = parseArgs({ options: { help: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    'out-dir': { type: 'string' }, 'photoshop-exe': { type: 'string' }, 'allow-existing': { type: 'boolean' } } });
  if (values.help) {
    console.log('Usage: node live-e2e-photoshop.mjs [--dry-run] [--out-dir DIR] [--photoshop-exe FILE] [--allow-existing]');
    return;
  }
  const exe = resolve(values['photoshop-exe'] ?? process.env.PHOTOSHOP_EXE ?? DEFAULT_PHOTOSHOP_PATH);
  const out = resolve(values['out-dir'] ?? join(root, 'runs/phase4-live-e2e-20261126/photoshop'));
  const files = [exe, join(root, 'scripts/photoshop-mcp-local.mjs'), join(root, 'scripts/core/verify_engine.py'),
    join(root, 'runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/core/server.js')];
  const missing = files.filter(file => !existsSync(file));
  if (missing.length) throw new Error('Missing Photoshop dependencies: ' + missing.join(', '));
  python(['-B', '-c', 'import PIL, numpy, tifffile']);
  if (values['dry-run']) {
    const mcp = await validatePlans(exe);
    console.log(JSON.stringify({ ok: true, app: 'photoshop', mode: 'dry-run', gui_started: false, out_dir: out,
      dependencies: files, source_bit_depths: [8, 16], checks: ['save-as', 'close', 'reopen', 'native_readback', 'physical'],
      mcp, jobs: jobs(out).map(({ id, name, depth, native }) => ({ id, tool: name, bit_depth: depth,
        ...(native ? { syntax_validated: true } : { schema_validated: true }) })) }));
    return;
  }
  process.exitCode = await live(exe, out, values['allow-existing'] === true) ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

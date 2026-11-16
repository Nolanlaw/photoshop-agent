import path from 'node:path';

export const FORBIDDEN_PAYLOAD_KEYS = Object.freeze([
  'script',
  'jsx',
  'code',
  'raw_jsx',
  'rawJsx',
  'eval',
  'execute_script',
  'photoshop_execute_script',
  'command_string',
  'commandString',
  'use_cloud',
  'cloud_select_subject',
  'use_generative',
  'generative_fill',
  'firefly',
  'cloud',
  'cloud_processing',
]);

const FORBIDDEN_KEY_SET = new Set(FORBIDDEN_PAYLOAD_KEYS.map((k) => k.toLowerCase()));

export const ISOLATION_MODES = Object.freeze([
  'device_select_subject',
  'device_then_matte',
  'matte_import',
]);

export const MATTE_CHANNEL_MODES = Object.freeze([
  'auto',
  'transparency',
  'luminance',
  'alpha1',
]);

export const BG_MODES = Object.freeze(['transparent', 'dark', 'light']);

export const INPUT_SCHEMAS = Object.freeze({
  probe: {
    action: 'probe',
    description:
      'Guarded read-only capability probe on Windows Photoshop 26.8 (checks PS 26.8 version, local autoCutout / smartBrushWorkspace / refineSelectionEdge / applyImageEvent descriptors without cloud toggle or arbitrary code).',
    properties: {
      source_path: { type: 'string', required: false },
      probe_device_key: { type: 'boolean', default: true },
      probe_select_and_mask: { type: 'boolean', default: true },
      probe_apply_image: { type: 'boolean', default: true },
      strict_local_device: { type: 'boolean', default: true },
      timeout_ms: { type: 'integer', min: 1000, max: 600000, default: 120000 },
    },
  },
  isolate: {
    action: 'isolate',
    description:
      'Non-destructive fixed-template hair isolation into editable Hair_Isolation_Group with native userMaskEnabled, preserved Original_SO, clipped Edge_Spill_Suppress, light/dark Comparison_Backgrounds, strict Save-As PSD, and optional RGBA/compare/100% crop PNG exports.',
    properties: {
      source_path: { type: 'string', required: true },
      output_psd_path: { type: 'string', required: true, ext: '.psd' },
      mode: { type: 'enum', values: ISOLATION_MODES, default: 'device_select_subject' },
      fallback_matte_path: { type: 'string', required: 'when mode !== device_select_subject' },
      matte_channel: { type: 'enum', values: MATTE_CHANNEL_MODES, default: 'auto' },
      matte_invert: { type: 'boolean', default: false },
      strict_local_device: { type: 'boolean', default: true },
      verify_reopen: { type: 'boolean', default: true },
      select_and_mask: {
        enabled: { type: 'boolean', default: true },
        radius_px: { type: 'number', min: 0, max: 250, default: 6 },
        smart_radius: { type: 'boolean', default: true },
        smooth: { type: 'number', min: 0, max: 100, default: 1 },
        feather_px: { type: 'number', min: 0, max: 250, default: 0.4 },
        contrast_pct: { type: 'number', min: 0, max: 100, default: 8 },
        shift_edge_pct: { type: 'number', min: -100, max: 100, default: -3 },
        decontaminate_colors: { type: 'boolean', default: true },
        decontaminate_amount_pct: { type: 'number', min: 0, max: 100, default: 60 },
      },
      edge_spill: {
        enabled: { type: 'boolean', default: true },
        edge_band_px: { type: 'number', min: 1, max: 64, default: 4 },
        hue: { type: 'number', min: -180, max: 180, default: 0 },
        saturation: { type: 'number', min: -100, max: 100, default: -45 },
        lightness: { type: 'number', min: -100, max: 100, default: -10 },
        opacity: { type: 'number', min: 0, max: 100, default: 70 },
      },
      comparison: {
        dark_hex: { type: 'hexColor', default: '#141820' },
        light_hex: { type: 'hexColor', default: '#F5F4F0' },
        default_active_bg: { type: 'enum', values: BG_MODES, default: 'dark' },
      },
      exports: {
        transparent_png_path: { type: 'string', ext: '.png' },
        dark_compare_png_path: { type: 'string', ext: '.png' },
        light_compare_png_path: { type: 'string', ext: '.png' },
        side_by_side_png_path: { type: 'string', ext: '.png' },
        hair_roi_px: {
          x: { type: 'integer', min: 0 },
          y: { type: 'integer', min: 0 },
          width: { type: 'integer', min: 1 },
          height: { type: 'integer', min: 1 },
        },
        crop_source_png_path: { type: 'string', ext: '.png' },
        crop_dark_png_path: { type: 'string', ext: '.png' },
        crop_light_png_path: { type: 'string', ext: '.png' },
        crop_transparent_png_path: { type: 'string', ext: '.png' },
      },
      timeout_ms: { type: 'integer', min: 1000, max: 600000, default: 180000 },
    },
  },
  'import-matte': {
    action: 'import-matte',
    description:
      'Offline PNG matte import into the editable subject mask using Apply Image or an alpha-channel transfer, preserving the source and edge corrections.',
    properties: {
      source_path: { type: 'string', required: true },
      matte_path: { type: 'string', required: true },
      output_psd_path: { type: 'string', required: true, ext: '.psd' },
      matte_channel: { type: 'enum', values: MATTE_CHANNEL_MODES, default: 'auto' },
      matte_invert: { type: 'boolean', default: false },
      verify_reopen: { type: 'boolean', default: true },
      edge_spill: 'same as isolate.edge_spill',
      comparison: 'same as isolate.comparison',
      exports: 'same as isolate.exports',
      timeout_ms: { type: 'integer', min: 1000, max: 600000, default: 180000 },
    },
  },
});

export const RECOMMENDED_WHITELIST_ADDITIONS = Object.freeze({
  policy: 'Fixed-template parameters only; photoshop_execute_script remains disabled.',
  capabilities: [
    {
      name: 'hair_probe',
      action: 'probe',
      description: 'Read-only probe of PS 26.8 local Select Subject / Select & Mask / Apply Image descriptors',
    },
    {
      name: 'hair_isolate',
      action: 'isolate',
      description: 'Fixed-template device Select Subject + Select & Mask + editable Hair_Isolation_Group + Save-As PSD',
    },
    {
      name: 'hair_import_matte',
      action: 'import-matte',
      description: 'Deterministic local alpha/PNG matte import into native Photoshop userMaskEnabled',
    },
  ],
});

export class SchemaValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SchemaValidationError';
  }
}

export function normalizeComparePath(rawPath) {
  if (typeof rawPath !== 'string') {
    throw new SchemaValidationError('Path must be a string.');
  }
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new SchemaValidationError('Path must be a non-empty string.');
  }
  if (trimmed.includes('\0')) {
    throw new SchemaValidationError('Path contains null byte.');
  }
  return path.win32.resolve(trimmed).replace(/\\/g, '/').toLowerCase();
}

export function toAbsoluteWindowsPath(rawPath) {
  if (typeof rawPath !== 'string') {
    throw new SchemaValidationError('Path must be a string.');
  }
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    throw new SchemaValidationError('Invalid file path.');
  }
  return path.win32.resolve(trimmed);
}

export function assertNoForbiddenKeys(value, trace = 'payload') {
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoForbiddenKeys(item, `${trace}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      if (FORBIDDEN_KEY_SET.has(key.toLowerCase())) {
        throw new SchemaValidationError(
          `Forbidden key "${key}" at ${trace}.${key}: arbitrary script payloads and cloud/generative flags are rejected.`,
        );
      }
      assertNoForbiddenKeys(nested, `${trace}.${key}`);
    }
  }
}

function assertPlainObject(val, label) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new SchemaValidationError(`${label} must be a JSON object.`);
  }
}

function assertAllowedKeys(obj, allowed, label) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new SchemaValidationError(`Unknown parameter "${key}" in ${label}.`);
    }
  }
}

function readBoolean(val, fallback, label) {
  if (val === undefined) return fallback;
  if (typeof val !== 'boolean') {
    throw new SchemaValidationError(`${label} must be a boolean.`);
  }
  return val;
}

function readNumber(val, fallback, min, max, label, integerOnly = false) {
  if (val === undefined) return fallback;
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new SchemaValidationError(`${label} must be a finite number.`);
  }
  if (integerOnly && !Number.isInteger(val)) {
    throw new SchemaValidationError(`${label} must be an integer.`);
  }
  if (val < min || val > max) {
    throw new SchemaValidationError(`${label} (${val}) must be between ${min} and ${max}.`);
  }
  return val;
}

function readEnum(val, fallback, allowed, label) {
  if (val === undefined) return fallback;
  if (typeof val !== 'string' || !allowed.includes(val)) {
    throw new SchemaValidationError(
      `${label} must be one of: ${allowed.join(', ')}.`,
    );
  }
  return val;
}

function readHexColor(val, fallback, label) {
  if (val === undefined) return fallback;
  if (typeof val !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    throw new SchemaValidationError(`${label} must be a 6-digit hex color like #141820.`);
  }
  return val.trim().toUpperCase();
}

function readRequiredPath(val, label, requiredExt = null) {
  if (typeof val !== 'string' || !val.trim()) {
    throw new SchemaValidationError(`${label} is required and must be a non-empty path.`);
  }
  const resolved = toAbsoluteWindowsPath(val);
  if (requiredExt && !resolved.toLowerCase().endsWith(requiredExt)) {
    throw new SchemaValidationError(`${label} must end with "${requiredExt}".`);
  }
  return resolved;
}

function readOptionalPath(val, label, requiredExt = null) {
  if (val === undefined || val === null) return null;
  if (typeof val !== 'string' || !val.trim()) {
    throw new SchemaValidationError(`${label} must be a non-empty string when provided.`);
  }
  const resolved = toAbsoluteWindowsPath(val);
  if (requiredExt && !resolved.toLowerCase().endsWith(requiredExt)) {
    throw new SchemaValidationError(`${label} must end with "${requiredExt}".`);
  }
  return resolved;
}

export function assertDistinctOutputPaths(protectedInputs, outputs) {
  const protectedMap = new Map();
  for (const [label, p] of protectedInputs) {
    if (!p) continue;
    protectedMap.set(normalizeComparePath(p), label);
  }
  const seenOutputs = new Map();
  for (const [label, p] of outputs) {
    if (!p) continue;
    const norm = normalizeComparePath(p);
    if (protectedMap.has(norm)) {
      throw new SchemaValidationError(
        `Save-As violation: ${label} ("${p}") matches protected input ${protectedMap.get(norm)}. Refusing to overwrite input.`,
      );
    }
    if (seenOutputs.has(norm)) {
      throw new SchemaValidationError(
        `Duplicate output path: ${label} and ${seenOutputs.get(norm)} both resolve to "${p}".`,
      );
    }
    seenOutputs.set(norm, label);
  }
}

export function validateProbeInput(rawInput = {}) {
  assertPlainObject(rawInput, 'probe input');
  assertNoForbiddenKeys(rawInput, 'probe');
  assertAllowedKeys(
    rawInput,
    new Set([
      'source_path',
      'probe_device_key',
      'probe_select_and_mask',
      'probe_apply_image',
      'strict_local_device',
      'timeout_ms',
    ]),
    'probe',
  );
  const strictLocal = readBoolean(rawInput.strict_local_device, true, 'strict_local_device');
  if (!strictLocal) {
    throw new SchemaValidationError(
      'strict_local_device cannot be disabled; cloud/generative execution is prohibited.',
    );
  }
  return {
    action: 'probe',
    source_path: readOptionalPath(rawInput.source_path, 'source_path'),
    probe_device_key: readBoolean(rawInput.probe_device_key, true, 'probe_device_key'),
    probe_select_and_mask: readBoolean(rawInput.probe_select_and_mask, true, 'probe_select_and_mask'),
    probe_apply_image: readBoolean(rawInput.probe_apply_image, true, 'probe_apply_image'),
    strict_local_device: true,
    timeout_ms: readNumber(rawInput.timeout_ms, 120000, 1000, 600000, 'timeout_ms', true),
  };
}

function validateSelectAndMask(raw = {}) {
  assertPlainObject(raw, 'select_and_mask');
  assertAllowedKeys(
    raw,
    new Set([
      'enabled',
      'radius_px',
      'smart_radius',
      'smooth',
      'feather_px',
      'contrast_pct',
      'shift_edge_pct',
      'decontaminate_colors',
      'decontaminate_amount_pct',
    ]),
    'select_and_mask',
  );
  return {
    enabled: readBoolean(raw.enabled, true, 'select_and_mask.enabled'),
    radius_px: readNumber(raw.radius_px, 6, 0, 250, 'select_and_mask.radius_px'),
    smart_radius: readBoolean(raw.smart_radius, true, 'select_and_mask.smart_radius'),
    smooth: readNumber(raw.smooth, 1, 0, 100, 'select_and_mask.smooth'),
    feather_px: readNumber(raw.feather_px, 0.4, 0, 250, 'select_and_mask.feather_px'),
    contrast_pct: readNumber(raw.contrast_pct, 8, 0, 100, 'select_and_mask.contrast_pct'),
    shift_edge_pct: readNumber(raw.shift_edge_pct, -3, -100, 100, 'select_and_mask.shift_edge_pct'),
    decontaminate_colors: readBoolean(
      raw.decontaminate_colors,
      true,
      'select_and_mask.decontaminate_colors',
    ),
    decontaminate_amount_pct: readNumber(
      raw.decontaminate_amount_pct,
      60,
      0,
      100,
      'select_and_mask.decontaminate_amount_pct',
    ),
  };
}

function validateEdgeSpill(raw = {}) {
  assertPlainObject(raw, 'edge_spill');
  assertAllowedKeys(
    raw,
    new Set(['enabled', 'edge_band_px', 'hue', 'saturation', 'lightness', 'opacity']),
    'edge_spill',
  );
  return {
    enabled: readBoolean(raw.enabled, true, 'edge_spill.enabled'),
    edge_band_px: readNumber(raw.edge_band_px, 4, 1, 64, 'edge_spill.edge_band_px'),
    hue: readNumber(raw.hue, 0, -180, 180, 'edge_spill.hue'),
    saturation: readNumber(raw.saturation, -45, -100, 100, 'edge_spill.saturation'),
    lightness: readNumber(raw.lightness, -10, -100, 100, 'edge_spill.lightness'),
    opacity: readNumber(raw.opacity, 70, 0, 100, 'edge_spill.opacity'),
  };
}

function validateComparison(raw = {}) {
  assertPlainObject(raw, 'comparison');
  assertAllowedKeys(raw, new Set(['dark_hex', 'light_hex', 'default_active_bg']), 'comparison');
  return {
    dark_hex: readHexColor(raw.dark_hex, '#141820', 'comparison.dark_hex'),
    light_hex: readHexColor(raw.light_hex, '#F5F4F0', 'comparison.light_hex'),
    default_active_bg: readEnum(
      raw.default_active_bg,
      'dark',
      BG_MODES,
      'comparison.default_active_bg',
    ),
  };
}

function validateExports(raw = {}) {
  assertPlainObject(raw, 'exports');
  assertAllowedKeys(
    raw,
    new Set([
      'transparent_png_path',
      'dark_compare_png_path',
      'light_compare_png_path',
      'side_by_side_png_path',
      'hair_roi_px',
      'crop_source_png_path',
      'crop_dark_png_path',
      'crop_light_png_path',
      'crop_transparent_png_path',
    ]),
    'exports',
  );

  let hairRoi = null;
  if (raw.hair_roi_px !== undefined && raw.hair_roi_px !== null) {
    assertPlainObject(raw.hair_roi_px, 'exports.hair_roi_px');
    assertAllowedKeys(raw.hair_roi_px, new Set(['x', 'y', 'width', 'height']), 'exports.hair_roi_px');
    hairRoi = {
      x: readNumber(raw.hair_roi_px.x, undefined, 0, 100000, 'exports.hair_roi_px.x', true),
      y: readNumber(raw.hair_roi_px.y, undefined, 0, 100000, 'exports.hair_roi_px.y', true),
      width: readNumber(
        raw.hair_roi_px.width,
        undefined,
        1,
        100000,
        'exports.hair_roi_px.width',
        true,
      ),
      height: readNumber(
        raw.hair_roi_px.height,
        undefined,
        1,
        100000,
        'exports.hair_roi_px.height',
        true,
      ),
    };
    if (
      hairRoi.x === undefined ||
      hairRoi.y === undefined ||
      hairRoi.width === undefined ||
      hairRoi.height === undefined
    ) {
      throw new SchemaValidationError('exports.hair_roi_px requires x, y, width, height.');
    }
  }

  const normalized = {
    transparent_png_path: readOptionalPath(
      raw.transparent_png_path,
      'exports.transparent_png_path',
      '.png',
    ),
    dark_compare_png_path: readOptionalPath(
      raw.dark_compare_png_path,
      'exports.dark_compare_png_path',
      '.png',
    ),
    light_compare_png_path: readOptionalPath(
      raw.light_compare_png_path,
      'exports.light_compare_png_path',
      '.png',
    ),
    side_by_side_png_path: readOptionalPath(
      raw.side_by_side_png_path,
      'exports.side_by_side_png_path',
      '.png',
    ),
    hair_roi_px: hairRoi,
    crop_source_png_path: readOptionalPath(
      raw.crop_source_png_path,
      'exports.crop_source_png_path',
      '.png',
    ),
    crop_dark_png_path: readOptionalPath(
      raw.crop_dark_png_path,
      'exports.crop_dark_png_path',
      '.png',
    ),
    crop_light_png_path: readOptionalPath(
      raw.crop_light_png_path,
      'exports.crop_light_png_path',
      '.png',
    ),
    crop_transparent_png_path: readOptionalPath(
      raw.crop_transparent_png_path,
      'exports.crop_transparent_png_path',
      '.png',
    ),
  };

  const hasCropOutput =
    normalized.crop_source_png_path ||
    normalized.crop_dark_png_path ||
    normalized.crop_light_png_path ||
    normalized.crop_transparent_png_path;
  if (hasCropOutput && !normalized.hair_roi_px) {
    throw new SchemaValidationError(
      'exports.hair_roi_px is required when any crop_*_png_path is requested.',
    );
  }
  return normalized;
}

function finalizeIsolationConfig(action, rawInput, forcedMode = null) {
  assertPlainObject(rawInput, `${action} input`);
  assertNoForbiddenKeys(rawInput, action);

  const allowed = new Set([
    'source_path',
    'output_psd_path',
    'matte_channel',
    'matte_invert',
    'strict_local_device',
    'verify_reopen',
    'select_and_mask',
    'edge_spill',
    'comparison',
    'exports',
    'timeout_ms',
  ]);
  if (action === 'import-matte') {
    allowed.add('matte_path');
  } else {
    allowed.add('mode');
    allowed.add('fallback_matte_path');
  }
  assertAllowedKeys(rawInput, allowed, action);

  const strictLocal = readBoolean(rawInput.strict_local_device, true, 'strict_local_device');
  if (!strictLocal) {
    throw new SchemaValidationError(
      'strict_local_device cannot be disabled; cloud/generative execution is prohibited.',
    );
  }

  const mode =
    forcedMode ||
    readEnum(rawInput.mode, 'device_select_subject', ISOLATION_MODES, 'mode');

  const sourcePath = readRequiredPath(rawInput.source_path, 'source_path');
  const outputPsdPath = readRequiredPath(rawInput.output_psd_path, 'output_psd_path', '.psd');

  const rawMatte =
    action === 'import-matte' ? rawInput.matte_path : rawInput.fallback_matte_path;
  const mattePath =
    action === 'import-matte'
      ? readRequiredPath(rawMatte, 'matte_path')
      : readOptionalPath(rawMatte, 'fallback_matte_path');

  if ((mode === 'matte_import' || mode === 'device_then_matte') && !mattePath) {
    throw new SchemaValidationError(
      `fallback_matte_path is required when mode="${mode}".`,
    );
  }

  const exportsCfg = validateExports(rawInput.exports || {});

  assertDistinctOutputPaths(
    [
      ['source_path', sourcePath],
      [action === 'import-matte' ? 'matte_path' : 'fallback_matte_path', mattePath],
    ],
    [
      ['output_psd_path', outputPsdPath],
      ['exports.transparent_png_path', exportsCfg.transparent_png_path],
      ['exports.dark_compare_png_path', exportsCfg.dark_compare_png_path],
      ['exports.light_compare_png_path', exportsCfg.light_compare_png_path],
      ['exports.side_by_side_png_path', exportsCfg.side_by_side_png_path],
      ['exports.crop_source_png_path', exportsCfg.crop_source_png_path],
      ['exports.crop_dark_png_path', exportsCfg.crop_dark_png_path],
      ['exports.crop_light_png_path', exportsCfg.crop_light_png_path],
      ['exports.crop_transparent_png_path', exportsCfg.crop_transparent_png_path],
    ],
  );

  return {
    action,
    mode,
    source_path: sourcePath,
    output_psd_path: outputPsdPath,
    fallback_matte_path: mattePath,
    matte_channel: readEnum(
      rawInput.matte_channel,
      'auto',
      MATTE_CHANNEL_MODES,
      'matte_channel',
    ),
    matte_invert: readBoolean(rawInput.matte_invert, false, 'matte_invert'),
    strict_local_device: true,
    verify_reopen: readBoolean(rawInput.verify_reopen, true, 'verify_reopen'),
    select_and_mask: validateSelectAndMask(rawInput.select_and_mask || {}),
    edge_spill: validateEdgeSpill(rawInput.edge_spill || {}),
    comparison: validateComparison(rawInput.comparison || {}),
    exports: exportsCfg,
    timeout_ms: readNumber(rawInput.timeout_ms, 180000, 1000, 600000, 'timeout_ms', true),
  };
}

export function validateIsolateInput(rawInput = {}) {
  return finalizeIsolationConfig('isolate', rawInput, null);
}

export function validateImportMatteInput(rawInput = {}) {
  return finalizeIsolationConfig('import-matte', rawInput, 'matte_import');
}

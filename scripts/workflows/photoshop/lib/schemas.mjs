import path from 'node:path';

/**
 * 建议新增至 runtime/photoshop/server-local.json -> PHOTOSHOP_TOOL_WHITELIST 的精确工具清单（基于 @alisaitteke/photoshop-mcp 1.7.38）
 * Exact additions recommended for PHOTOSHOP_TOOL_WHITELIST (verified against pinned v1.7.38).
 * NOTE: photoshop_execute_script MUST stay unregistered / excluded.
 */
export const CURRENT_WHITELIST_TOOLS = [
  'photoshop_ping',
  'photoshop_get_state',
  'photoshop_open_image',
  'photoshop_close_document',
  'photoshop_save_document',
  'photoshop_get_document_info',
  'photoshop_get_layers',
  'photoshop_select_layer_by_name',
  'photoshop_update_text_content',
  'photoshop_export_as',
];

export const RECOMMENDED_WHITELIST_ADDITIONS = [
  {
    name: 'photoshop_list_documents',
    category: 'document_identity',
    coreInputs: {},
    notes: 'Enumerate open tabs with unique document id and path before selecting or editing.',
  },
  {
    name: 'photoshop_set_active_document',
    category: 'document_identity',
    coreInputs: { document_id: 'number?', index: 'number?', document_name: 'string?' },
    notes: 'Switch active document reliably by document_id when multiple tabs exist.',
  },
  {
    name: 'photoshop_get_preview',
    category: 'inspection',
    coreInputs: { max_dimension_px: 'number?', quality: 'number?' },
    notes: 'Inspect visual state via flattened JPEG preview.',
  },
  {
    name: 'photoshop_get_capabilities',
    category: 'inspection',
    coreInputs: {},
    notes: 'Verify PS 26.8 host version and available scriptable features.',
  },
  {
    name: 'photoshop_create_document',
    category: 'document_identity',
    coreInputs: { width: 'number?', height: 'number?', resolution: 'number?', colorMode: 'string?' },
    notes: 'Create clean canvas or comparison strip when needed.',
  },
  {
    name: 'photoshop_place_image',
    category: 'smart_object_mockup',
    coreInputs: { filePath: 'string (required)', x: 'number?', y: 'number?' },
    notes: 'Place artwork as embedded Smart Object layer.',
  },
  {
    name: 'photoshop_convert_to_smart_object',
    category: 'smart_object_mockup',
    coreInputs: { layer_name: 'string?' },
    notes: 'Wrap base/artwork layer into non-destructive Smart Object before edits.',
  },
  {
    name: 'photoshop_replace_smart_object_contents',
    category: 'smart_object_mockup',
    coreInputs: { file_path: 'string (required, absolute)', layer_name: 'string?' },
    notes: 'Replace Smart Object contents directly (ensure aspect/pixel size matches embedded PSB to retain warp!).',
  },
  {
    name: 'photoshop_edit_smart_object_contents',
    category: 'smart_object_mockup',
    coreInputs: { layer_name: 'string?' },
    notes: 'Open embedded PSB contents when asset scaling inside original container size is needed.',
  },
  {
    name: 'photoshop_create_smart_object_via_copy',
    category: 'smart_object_mockup',
    coreInputs: { layer_name: 'string?' },
    notes: 'Duplicate unlinked Smart Object container safely.',
  },
  {
    name: 'photoshop_create_layer',
    category: 'layer_stack',
    coreInputs: { name: 'string?' },
    notes: 'Create named working raster layer.',
  },
  {
    name: 'photoshop_duplicate_layer',
    category: 'layer_stack',
    coreInputs: { newName: 'string?' },
    notes: 'Clone active layer before rasterizing so Original Smart Object remains untouched.',
  },
  {
    name: 'photoshop_rename_layer',
    category: 'layer_stack',
    coreInputs: { name: 'string (required)' },
    notes: 'Assign deterministic layer names for downstream selection.',
  },
  {
    name: 'photoshop_set_layer_blend_mode',
    category: 'layer_stack',
    coreInputs: { blendMode: 'string (required)' },
    notes: 'Set Multiply / Screen / Soft Light / Linear Light blend modes.',
  },
  {
    name: 'photoshop_set_layer_opacity',
    category: 'layer_stack',
    coreInputs: { opacity: 'number (required, 0..100)' },
    notes: 'Dial highlight/shadow/retouch layer opacity.',
  },
  {
    name: 'photoshop_set_layer_visibility',
    category: 'layer_stack',
    coreInputs: { visible: 'boolean (required)' },
    notes: 'Toggle before/after or helper layers cleanly.',
  },
  {
    name: 'photoshop_move_layer_to_position',
    category: 'layer_stack',
    coreInputs: { targetLayerName: 'string (required)', position: "'ABOVE' | 'BELOW' | 'TOP' | 'BOTTOM'" },
    notes: 'Order highlight/shadow/curves layers deterministically.',
  },
  {
    name: 'photoshop_select_rectangle',
    category: 'local_selection_mask',
    coreInputs: { left: 'number', top: 'number', right: 'number', bottom: 'number', mode: "'replace'|'add'|'subtract'|'intersect'" },
    notes: 'Pixel bounding box selection for atomic workflows.',
  },
  {
    name: 'photoshop_select_ellipse',
    category: 'local_selection_mask',
    coreInputs: { left: 'number', top: 'number', right: 'number', bottom: 'number' },
    notes: 'Soft oval ROI selection.',
  },
  {
    name: 'photoshop_select_subject',
    category: 'local_selection_mask',
    coreInputs: { sample_all_layers: 'boolean?' },
    notes: 'Native subject isolation (useful around hair/subject silhouette before masking).',
  },
  {
    name: 'photoshop_get_selection_bounds',
    category: 'local_selection_mask',
    coreInputs: {},
    notes: 'Verify selection pixel rectangle before fill or mask.',
  },
  {
    name: 'photoshop_expand_selection',
    category: 'local_selection_mask',
    coreInputs: { pixels: 'number (required)' },
    notes: 'Expand selection around blemish/distraction.',
  },
  {
    name: 'photoshop_contract_selection',
    category: 'local_selection_mask',
    coreInputs: { pixels: 'number (required)' },
    notes: 'Contract hair/cutout selection to remove background halo.',
  },
  {
    name: 'photoshop_feather_selection',
    category: 'local_selection_mask',
    coreInputs: { pixels: 'number (required)' },
    notes: 'Feather selection edges prior to curves/fill/mask.',
  },
  {
    name: 'photoshop_invert_selection',
    category: 'local_selection_mask',
    coreInputs: {},
    notes: 'Invert foreground/background selection.',
  },
  {
    name: 'photoshop_deselect',
    category: 'local_selection_mask',
    coreInputs: {},
    notes: 'Clear active marquee after local edit.',
  },
  {
    name: 'photoshop_save_selection',
    category: 'local_selection_mask',
    coreInputs: { channel_name: 'string?' },
    notes: 'Persist reusable selection as alpha channel.',
  },
  {
    name: 'photoshop_content_aware_fill',
    category: 'local_retouch_offline',
    coreInputs: {},
    notes: 'Native offline Content-Aware Fill inside active selection (no cloud credit required).',
  },
  {
    name: 'photoshop_create_layer_mask',
    category: 'local_selection_mask',
    coreInputs: {},
    notes: 'Reveal active selection as editable user mask.',
  },
  {
    name: 'photoshop_apply_gradient_mask',
    category: 'local_selection_mask',
    coreInputs: { direction: 'string?', start_pct: 'number?', end_pct: 'number?', angle_deg: 'number?' },
    notes: 'Soft directional mask transition.',
  },
  {
    name: 'photoshop_create_clipping_mask',
    category: 'local_selection_mask',
    coreInputs: { layer_name: 'string?' },
    notes: 'Clip highlights, shadows, or local adjustments to target layer.',
  },
  {
    name: 'photoshop_release_clipping_mask',
    category: 'local_selection_mask',
    coreInputs: { layer_name: 'string?' },
    notes: 'Release clipping mask when reordering stack.',
  },
  {
    name: 'photoshop_adjust_curves',
    category: 'tonal_and_filter',
    coreInputs: { preset: "'auto_tone' | 'neutral'" },
    notes: 'Non-destructive Curves adjustment layer (preset-only; custom points/ROI masks handled by local-retouch template).',
  },
  {
    name: 'photoshop_apply_gaussian_blur',
    category: 'tonal_and_filter',
    coreInputs: { radius: 'number (required)' },
    notes: 'Gaussian blur on raster layer or selection.',
  },
  {
    name: 'photoshop_apply_high_pass',
    category: 'tonal_and_filter',
    coreInputs: { radius: 'number (required, 0.1..250)' },
    notes: 'High-frequency detail extraction fallback.',
  },
  {
    name: 'photoshop_apply_smart_blur',
    category: 'tonal_and_filter',
    coreInputs: { radius: 'number (0.1..100)', threshold: 'number (0.1..100)', mode: 'string?', quality: 'string?' },
    notes: 'Edge-preserving smoothing for FS Low or texture cleanup.',
  },
  {
    name: 'photoshop_apply_layer_style',
    category: 'layer_stack',
    coreInputs: { style: 'string?', red: 'number?', green: 'number?', blue: 'number?', opacity: 'number?', size: 'number?', distance: 'number?', angle: 'number?' },
    notes: 'Add non-destructive Drop Shadow / Outer effects cleanly.',
  },
  {
    name: 'photoshop_undo',
    category: 'history',
    coreInputs: { steps: 'number?' },
    notes: 'Roll back reversible history step.',
  },
  {
    name: 'photoshop_get_history',
    category: 'history',
    coreInputs: {},
    notes: 'Audit recent history states.',
  },
  {
    name: 'photoshop_recipe_batch_mockup_replace',
    category: 'recipe_reuse_with_wrapper',
    coreInputs: { smart_object_layer_name: 'string (required)', assets_dir: 'string (required)', quality: 'number? (1..12, default 10)' },
    notes: 'Reuse upstream recipe for quick JPEG-only previews on active PSD; use wrapper `mockup-batch` for editable PSD Save-As, target identity guard, warp check, and per-SKU reconciliation.',
  },
  {
    name: 'photoshop_recipe_frequency_separation',
    category: 'recipe_reuse_8bit_only',
    coreInputs: { radius_px: 'number? (1..50, default 6)' },
    notes: '8-BIT RASTER ONLY: fails tonal midpoint on 16-bit images and rasterizes active Smart Object in place. Use wrapper `local-retouch` for 16-bit and SO preservation.',
  },
  {
    name: 'photoshop_recipe_dodge_burn',
    category: 'recipe_reuse_shell_only',
    coreInputs: { blend_mode: "'overlay' | 'soft_light' (default 'overlay')" },
    notes: 'Creates empty 50% gray D&B shell layer and rasterizes active SO in place; follow up with local-retouch ROI strokes.',
  },
  {
    name: 'photoshop_recipe_remove_distraction',
    category: 'recipe_reuse_with_offline_flag',
    coreInputs: { feather_px: 'number? (0..20)', use_generative: 'boolean? (pass false for offline)' },
    notes: 'Set `use_generative: false` for native offline Content-Aware Fill on active pixel selection.',
  },
  {
    name: 'photoshop_recipe_remove_background',
    category: 'recipe_reuse',
    coreInputs: { feather_px: 'number? (0..20)', keep_shadow: 'boolean?', use_generative: 'boolean? (default false)' },
    notes: 'Subject cutout with user mask (`revealSelection`) for hair/packaging masking.',
  },
];

export const REJECTED_SCRIPT_KEYS = new Set([
  'script',
  'jsx',
  'code',
  'raw_jsx',
  'eval',
  'photoshop_execute_script',
]);

export const INPUT_SCHEMAS = {
  inspect: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'photoshop-capability/inspect',
    type: 'object',
    additionalProperties: false,
    required: ['template_path'],
    properties: {
      template_path: { type: 'string', minLength: 1, description: 'Absolute path to target PSD/PSB/image.' },
      expected_document_id: { type: 'integer', minimum: 1 },
      expected_document_name: { type: 'string', minLength: 1 },
      layer_name: { type: 'string', minLength: 1, description: 'Optional Smart Object or target layer to inspect.' },
    },
  },
  'mockup-batch': {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'photoshop-capability/mockup-batch',
    type: 'object',
    additionalProperties: false,
    required: ['template_psd_path', 'smart_object_layer_name'],
    properties: {
      template_psd_path: { type: 'string', minLength: 1, description: 'Source template PSD/PSB (opened read-only logically, never overwritten).' },
      expected_document_id: { type: 'integer', minimum: 1 },
      expected_document_name: { type: 'string', minLength: 1 },
      smart_object_layer_name: { type: 'string', minLength: 1 },
      items: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['sku', 'asset_path'],
          properties: {
            sku: { type: 'string', minLength: 1 },
            asset_path: { type: 'string', minLength: 1 },
            output_psd_path: { type: 'string', minLength: 1 },
            preview_path: { type: 'string', minLength: 1 },
          },
        },
      },
      assets_dir: { type: 'string', minLength: 1, description: 'Optional directory of assets when `items` is omitted.' },
      output_dir: { type: 'string', minLength: 1, description: 'Required when any item omits `output_psd_path` or when using `assets_dir`.' },
      swap_strategy: {
        type: 'string',
        enum: ['preserve_container_place', 'direct_replace_strict'],
        default: 'preserve_container_place',
        description: 'preserve_container_place edits inside embedded PSB preserving container dimensions & warp; direct_replace_strict requires pixel dimensions match.',
      },
      fit_mode: { type: 'string', enum: ['cover', 'contain', 'stretch'], default: 'cover' },
      dimension_tolerance_px: { type: 'number', minimum: 0, default: 2 },
      preview_format: { type: 'string', enum: ['JPEG', 'PNG'], default: 'JPEG' },
      preview_quality: { type: 'integer', minimum: 1, maximum: 12, default: 10 },
      max_preview_dimension_px: { type: 'integer', minimum: 128, maximum: 8000, default: 1600 },
      verify_reopen: { type: 'boolean', default: true },
      continue_on_item_error: { type: 'boolean', default: true },
      close_template_without_saving: { type: 'boolean', default: true },
      reconcile_manifest_path: { type: 'string', minLength: 1 },
    },
  },
  'mockup-quad': {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'photoshop-capability/mockup-quad',
    type: 'object',
    additionalProperties: false,
    required: ['base_image_path', 'output_psd_path', 'quad'],
    properties: {
      base_image_path: { type: 'string', minLength: 1, description: 'Local base photo/scene (never overwritten).' },
      label_image_path: { type: 'string', minLength: 1, description: 'Optional initial graphic placed inside SO_Label; if omitted creates clean editable reference artwork.' },
      output_psd_path: { type: 'string', minLength: 1, description: 'Distinct editable mockup .psd path.' },
      preview_path: { type: 'string', minLength: 1 },
      smart_object_layer_name: { type: 'string', minLength: 1, default: 'SO_Label' },
      quad: {
        type: 'object',
        additionalProperties: false,
        required: ['tl', 'tr', 'br', 'bl'],
        properties: {
          coord_space: { type: 'string', enum: ['normalized', 'pixels'], default: 'normalized' },
          tl: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
          tr: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
          br: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
          bl: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        },
      },
      warp_candidate: {
        type: 'string',
        enum: ['am_custom_envelope_4x4', 'am_cylinder_arch', 'affine_bounds_only'],
        default: 'am_custom_envelope_4x4',
      },
      curvature: {
        type: 'object',
        additionalProperties: false,
        properties: {
          top_sag_px: { type: 'number', default: 0 },
          bottom_sag_px: { type: 'number', default: 0 },
          left_bulge_px: { type: 'number', default: 0 },
          right_bulge_px: { type: 'number', default: 0 },
          cylinder_bend_pct: { type: 'number', minimum: -100, maximum: 100, default: 25 },
        },
      },
      shading: {
        type: 'object',
        additionalProperties: false,
        properties: {
          highlight_opacity_pct: { type: 'number', minimum: 0, maximum: 100, default: 35 },
          shadow_opacity_pct: { type: 'number', minimum: 0, maximum: 100, default: 45 },
          base_multiply_opacity_pct: { type: 'number', minimum: 0, maximum: 100, default: 55 },
          bevel: {
            type: 'object',
            additionalProperties: false,
            properties: {
              enabled: { type: 'boolean', default: false },
              size_px: { type: 'number', minimum: 1, maximum: 50, default: 4 },
              depth_pct: { type: 'number', minimum: 1, maximum: 500, default: 100 },
            },
          },
        },
      },
      max_preview_dimension_px: { type: 'integer', minimum: 128, maximum: 8000, default: 1600 },
      verify_reopen: { type: 'boolean', default: true },
    },
  },
  'local-retouch': {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'photoshop-capability/local-retouch',
    type: 'object',
    additionalProperties: false,
    required: ['source_path', 'output_psd_path', 'rois'],
    properties: {
      source_path: { type: 'string', minLength: 1, description: 'Source PSD/TIF/PNG/JPG (never overwritten).' },
      output_psd_path: { type: 'string', minLength: 1, description: 'Distinct editable .psd path.' },
      output_dir: { type: 'string', minLength: 1, description: 'Directory for previews and 100% crop pairs (defaults to output_psd_path parent).' },
      expected_document_id: { type: 'integer', minimum: 1 },
      expected_document_name: { type: 'string', minLength: 1 },
      preserve_original_smart_object: { type: 'boolean', default: true },
      frequency_separation: {
        type: 'object',
        additionalProperties: false,
        properties: {
          enabled: { type: 'boolean', default: true },
          radius_px: { type: 'number', minimum: 0.5, maximum: 50, default: 6 },
        },
      },
      dodge_burn: {
        type: 'object',
        additionalProperties: false,
        properties: {
          enabled: { type: 'boolean', default: true },
          blend_mode: { type: 'string', enum: ['soft_light', 'overlay'], default: 'soft_light' },
        },
      },
      rois: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'mode', 'bounds'],
          properties: {
            id: { type: 'string', minLength: 1 },
            mode: {
              type: 'string',
              enum: [
                'remove_distraction',
                'clone_patch',
                'dodge',
                'burn',
                'curves',
                'fs_smooth',
                'fs_texture_clone',
                'hair_edge',
              ],
            },
            bounds: {
              type: 'object',
              additionalProperties: false,
              required: ['x1', 'y1', 'x2', 'y2'],
              properties: {
                x1: { type: 'number', minimum: 0, maximum: 1 },
                y1: { type: 'number', minimum: 0, maximum: 1 },
                x2: { type: 'number', minimum: 0, maximum: 1 },
                y2: { type: 'number', minimum: 0, maximum: 1 },
              },
            },
            shape: { type: 'string', enum: ['ellipse', 'rectangle'], default: 'ellipse' },
            feather_px: { type: 'number', minimum: 0, maximum: 60, default: 6 },
            strength: { type: 'number', minimum: 1, maximum: 100, default: 22 },
            source_point: {
              type: 'object',
              additionalProperties: false,
              required: ['x', 'y'],
              properties: {
                x: { type: 'number', minimum: 0, maximum: 1 },
                y: { type: 'number', minimum: 0, maximum: 1 },
              },
            },
            curve_points: {
              type: 'array',
              minItems: 2,
              maxItems: 16,
              items: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'integer', minimum: 0, maximum: 255 },
              },
            },
            stroke_points: {
              type: 'array',
              minItems: 2,
              maxItems: 128,
              description: 'Optional normalized [x, y] stroke points for real ToolType.BRUSH painting inside Dodge/Burn or hair fringe.',
              items: {
                type: 'array',
                minItems: 2,
                maxItems: 2,
                items: { type: 'number', minimum: 0, maximum: 1 },
              },
            },
            brush_diameter_px: { type: 'number', minimum: 1, maximum: 500, default: 28 },
            brush_hardness_pct: { type: 'number', minimum: 0, maximum: 100, default: 0 },
            blur_radius_px: { type: 'number', minimum: 0.5, maximum: 40, default: 4 },
            crop_padding_norm: { type: 'number', minimum: 0, maximum: 0.25, default: 0.04 },
            notes: { type: 'string' },
          },
        },
      },
      export_100pct_crops: { type: 'boolean', default: true },
      max_preview_dimension_px: { type: 'integer', minimum: 128, maximum: 8000, default: 1600 },
      verify_reopen: { type: 'boolean', default: true },
    },
    disclaimer: 'Creative and aesthetic retouching judgment is NOT validated by template verification or offline tests.',
  },
};

export function assertSafeObjectKeys(obj, ctx = 'input') {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error(`${ctx} must be a plain JSON object`);
  }
  for (const [k, v] of Object.entries(obj)) {
    if (REJECTED_SCRIPT_KEYS.has(k)) {
      throw new Error(`Forbidden arbitrary code key "${k}" at ${ctx}; only fixed-template parameters are allowed`);
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      assertSafeObjectKeys(v, `${ctx}.${k}`);
    } else if (Array.isArray(v)) {
      v.forEach((item, idx) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          assertSafeObjectKeys(item, `${ctx}.${k}[${idx}]`);
        }
      });
    }
  }
}

export function normalizeComparePath(filePath) {
  return path.resolve(String(filePath)).replace(/\//g, '\\').toLowerCase();
}

export function assertDistinctOutputPath(sourcePath, outputPath, label = 'output_psd_path') {
  if (!outputPath || typeof outputPath !== 'string') {
    throw new Error(`${label} must be a non-empty file path`);
  }
  if (normalizeComparePath(sourcePath) === normalizeComparePath(outputPath)) {
    throw new Error(`Non-destructive Save-As violation: ${label} must differ from source file (${outputPath})`);
  }
}

export function assertPsdExtension(filePath, label = 'output_psd_path') {
  const ext = path.extname(String(filePath)).toLowerCase();
  if (ext !== '.psd' && ext !== '.psb') {
    throw new Error(`${label} must use .psd or .psb extension for editable output (got "${ext || 'none'}")`);
  }
}

function assertNonEmptyString(val, name) {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new Error(`${name} must be a non-empty string`);
  }
  return val.trim();
}

function assertBoundedNumber(val, name, min, max) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`${name} must be a finite number in [${min}, ${max}] (got ${val})`);
  }
  return val;
}

export function validateInspectInput(raw) {
  assertSafeObjectKeys(raw, 'inspect');
  const templatePath = path.resolve(assertNonEmptyString(raw.template_path, 'template_path'));
  const expectedDocumentId =
    raw.expected_document_id === undefined
      ? null
      : Math.trunc(assertBoundedNumber(raw.expected_document_id, 'expected_document_id', 1, 1e9));
  const expectedDocumentName =
    raw.expected_document_name === undefined ? null : assertNonEmptyString(raw.expected_document_name, 'expected_document_name');
  const layerName = raw.layer_name === undefined ? null : assertNonEmptyString(raw.layer_name, 'layer_name');
  return {
    template_path: templatePath,
    expected_document_id: expectedDocumentId,
    expected_document_name: expectedDocumentName,
    layer_name: layerName,
  };
}

export function validateMockupBatchInput(raw) {
  assertSafeObjectKeys(raw, 'mockup-batch');
  const templatePath = path.resolve(assertNonEmptyString(raw.template_psd_path, 'template_psd_path'));
  const smartObjectLayerName = assertNonEmptyString(raw.smart_object_layer_name, 'smart_object_layer_name');
  const expectedDocumentId =
    raw.expected_document_id === undefined
      ? null
      : Math.trunc(assertBoundedNumber(raw.expected_document_id, 'expected_document_id', 1, 1e9));
  const expectedDocumentName =
    raw.expected_document_name === undefined ? null : assertNonEmptyString(raw.expected_document_name, 'expected_document_name');

  const swapStrategy = raw.swap_strategy ?? 'preserve_container_place';
  if (!['preserve_container_place', 'direct_replace_strict'].includes(swapStrategy)) {
    throw new Error(`Invalid swap_strategy "${swapStrategy}"`);
  }
  const fitMode = raw.fit_mode ?? 'cover';
  if (!['cover', 'contain', 'stretch'].includes(fitMode)) {
    throw new Error(`Invalid fit_mode "${fitMode}"`);
  }
  const previewFormat = raw.preview_format ?? 'JPEG';
  if (!['JPEG', 'PNG'].includes(previewFormat)) {
    throw new Error(`Invalid preview_format "${previewFormat}"`);
  }
  const previewQuality = Math.trunc(assertBoundedNumber(raw.preview_quality ?? 10, 'preview_quality', 1, 12));
  const maxPreviewDim = Math.trunc(assertBoundedNumber(raw.max_preview_dimension_px ?? 1600, 'max_preview_dimension_px', 128, 8000));
  const dimTolPx = assertBoundedNumber(raw.dimension_tolerance_px ?? 2, 'dimension_tolerance_px', 0, 500);
  const outputDir = raw.output_dir ? path.resolve(assertNonEmptyString(raw.output_dir, 'output_dir')) : null;
  const assetsDir = raw.assets_dir ? path.resolve(assertNonEmptyString(raw.assets_dir, 'assets_dir')) : null;

  let items = raw.items;
  if ((!Array.isArray(items) || items.length === 0) && !assetsDir) {
    throw new Error('Either non-empty `items` or `assets_dir` is required');
  }
  if (!items) {
    if (!outputDir) throw new Error('`output_dir` is required when scanning `assets_dir`');
    items = [];
  } else {
    const seenOutputs = new Set();
    items = items.map((item, idx) => {
      assertSafeObjectKeys(item, `items[${idx}]`);
      const sku = assertNonEmptyString(item.sku, `items[${idx}].sku`);
      const assetPath = path.resolve(assertNonEmptyString(item.asset_path, `items[${idx}].asset_path`));
      const safeSlug = sku.replace(/[^A-Za-z0-9._-]+/g, '_');
      const outPsd = item.output_psd_path
        ? path.resolve(assertNonEmptyString(item.output_psd_path, `items[${idx}].output_psd_path`))
        : outputDir
          ? path.join(outputDir, `${safeSlug}.psd`)
          : (() => {
              throw new Error(`items[${idx}].output_psd_path is required when output_dir is omitted`);
            })();
      assertPsdExtension(outPsd, `items[${idx}].output_psd_path`);
      assertDistinctOutputPath(templatePath, outPsd, `items[${idx}].output_psd_path`);
      assertDistinctOutputPath(assetPath, outPsd, `items[${idx}].output_psd_path vs asset_path`);
      const normOut = normalizeComparePath(outPsd);
      if (seenOutputs.has(normOut)) {
        throw new Error(`Duplicate output_psd_path across items: ${outPsd}`);
      }
      seenOutputs.add(normOut);
      const ext = previewFormat === 'PNG' ? '.png' : '.jpg';
      const previewPath = item.preview_path
        ? path.resolve(assertNonEmptyString(item.preview_path, `items[${idx}].preview_path`))
        : path.join(path.dirname(outPsd), `${path.basename(outPsd, path.extname(outPsd))}-preview${ext}`);
      if (previewFormat === 'PNG' ? !/[.]png$/i.test(previewPath) : !/[.]jpe?g$/i.test(previewPath)) {
        throw new Error('Preview extension does not match '+previewFormat+': '+previewPath);
      }
      assertDistinctOutputPath(templatePath, previewPath, `items[${idx}].preview_path`);
      assertDistinctOutputPath(assetPath, previewPath, `items[${idx}].preview_path`);
      return {
        sku,
        asset_path: assetPath,
        output_psd_path: outPsd,
        preview_path: previewPath,
      };
    });
  }

  const reconcileManifestPath = raw.reconcile_manifest_path
    ? path.resolve(assertNonEmptyString(raw.reconcile_manifest_path, 'reconcile_manifest_path'))
    : outputDir
      ? path.join(outputDir, 'reconcile-manifest.json')
      : items.length > 0
        ? path.join(path.dirname(items[0].output_psd_path), 'reconcile-manifest.json')
        : null;

  return {
    template_psd_path: templatePath,
    expected_document_id: expectedDocumentId,
    expected_document_name: expectedDocumentName,
    smart_object_layer_name: smartObjectLayerName,
    items,
    assets_dir: assetsDir,
    output_dir: outputDir,
    swap_strategy: swapStrategy,
    fit_mode: fitMode,
    dimension_tolerance_px: dimTolPx,
    preview_format: previewFormat,
    preview_quality: previewQuality,
    max_preview_dimension_px: maxPreviewDim,
    verify_reopen: raw.verify_reopen ?? true,
    continue_on_item_error: raw.continue_on_item_error ?? true,
    close_template_without_saving: raw.close_template_without_saving ?? true,
    reconcile_manifest_path: reconcileManifestPath,
  };
}

export function validateMockupQuadInput(raw) {
  assertSafeObjectKeys(raw, 'mockup-quad');
  const baseImagePath = path.resolve(assertNonEmptyString(raw.base_image_path, 'base_image_path'));
  const labelImagePath = raw.label_image_path ? path.resolve(assertNonEmptyString(raw.label_image_path, 'label_image_path')) : null;
  const outputPsdPath = path.resolve(assertNonEmptyString(raw.output_psd_path, 'output_psd_path'));
  assertPsdExtension(outputPsdPath, 'output_psd_path');
  assertDistinctOutputPath(baseImagePath, outputPsdPath, 'output_psd_path');
  if (labelImagePath) {
    assertDistinctOutputPath(labelImagePath, outputPsdPath, 'output_psd_path vs label_image_path');
  }
  const previewPath = raw.preview_path
    ? path.resolve(assertNonEmptyString(raw.preview_path, 'preview_path'))
    : path.join(path.dirname(outputPsdPath), `${path.basename(outputPsdPath, path.extname(outputPsdPath))}-preview.jpg`);
  assertDistinctOutputPath(baseImagePath, previewPath, 'preview_path');

  const quad = raw.quad;
  if (!quad || typeof quad !== 'object') throw new Error('quad is required');
  const coordSpace = quad.coord_space ?? 'normalized';
  if (!['normalized', 'pixels'].includes(coordSpace)) {
    throw new Error(`Invalid quad.coord_space "${coordSpace}"`);
  }
  const corners = {};
  for (const key of ['tl', 'tr', 'br', 'bl']) {
    const pt = quad[key];
    if (!Array.isArray(pt) || pt.length !== 2 || typeof pt[0] !== 'number' || typeof pt[1] !== 'number' || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      throw new Error(`quad.${key} must be [x, y] finite numbers`);
    }
    if (coordSpace === 'normalized') {
      assertBoundedNumber(pt[0], `quad.${key}[0]`, 0, 1);
      assertBoundedNumber(pt[1], `quad.${key}[1]`, 0, 1);
    } else if (pt[0] < 0 || pt[1] < 0) {
      throw new Error(`quad.${key} pixel coordinates must be >= 0`);
    }
    corners[key] = [pt[0], pt[1]];
  }
  // Ensure quad has non-degenerate area (shoelace formula)
  const pts = [corners.tl, corners.tr, corners.br, corners.bl];
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % 4];
    area2 += x1 * y2 - x2 * y1;
  }
  if (Math.abs(area2) < 1e-6) {
    throw new Error('quad has degenerate zero area; provide distinct TL, TR, BR, BL corners');
  }

  const warpCandidate = raw.warp_candidate ?? 'am_custom_envelope_4x4';
  if (!['am_custom_envelope_4x4', 'am_cylinder_arch', 'affine_bounds_only'].includes(warpCandidate)) {
    throw new Error(`Invalid warp_candidate "${warpCandidate}"`);
  }

  const curv = raw.curvature ?? {};
  const shading = raw.shading ?? {};
  const bevel = shading.bevel ?? {};

  return {
    base_image_path: baseImagePath,
    label_image_path: labelImagePath,
    output_psd_path: outputPsdPath,
    preview_path: previewPath,
    smart_object_layer_name: assertNonEmptyString(raw.smart_object_layer_name ?? 'SO_Label', 'smart_object_layer_name'),
    quad: { coord_space: coordSpace, ...corners },
    warp_candidate: warpCandidate,
    curvature: {
      top_sag_px: assertBoundedNumber(curv.top_sag_px ?? 0, 'curvature.top_sag_px', -2000, 2000),
      bottom_sag_px: assertBoundedNumber(curv.bottom_sag_px ?? 0, 'curvature.bottom_sag_px', -2000, 2000),
      left_bulge_px: assertBoundedNumber(curv.left_bulge_px ?? 0, 'curvature.left_bulge_px', -2000, 2000),
      right_bulge_px: assertBoundedNumber(curv.right_bulge_px ?? 0, 'curvature.right_bulge_px', -2000, 2000),
      cylinder_bend_pct: assertBoundedNumber(curv.cylinder_bend_pct ?? 25, 'curvature.cylinder_bend_pct', -100, 100),
    },
    shading: {
      highlight_opacity_pct: assertBoundedNumber(shading.highlight_opacity_pct ?? 35, 'shading.highlight_opacity_pct', 0, 100),
      shadow_opacity_pct: assertBoundedNumber(shading.shadow_opacity_pct ?? 45, 'shading.shadow_opacity_pct', 0, 100),
      base_multiply_opacity_pct: assertBoundedNumber(shading.base_multiply_opacity_pct ?? 55, 'shading.base_multiply_opacity_pct', 0, 100),
      bevel: {
        enabled: Boolean(bevel.enabled ?? false),
        size_px: assertBoundedNumber(bevel.size_px ?? 4, 'shading.bevel.size_px', 1, 50),
        depth_pct: assertBoundedNumber(bevel.depth_pct ?? 100, 'shading.bevel.depth_pct', 1, 500),
      },
    },
    max_preview_dimension_px: Math.trunc(assertBoundedNumber(raw.max_preview_dimension_px ?? 1600, 'max_preview_dimension_px', 128, 8000)),
    verify_reopen: raw.verify_reopen ?? true,
  };
}

const VALID_ROI_MODES = new Set([
  'remove_distraction',
  'clone_patch',
  'dodge',
  'burn',
  'curves',
  'fs_smooth',
  'fs_texture_clone',
  'hair_edge',
]);

export function validateLocalRetouchInput(raw) {
  assertSafeObjectKeys(raw, 'local-retouch');
  const sourcePath = path.resolve(assertNonEmptyString(raw.source_path, 'source_path'));
  const outputPsdPath = path.resolve(assertNonEmptyString(raw.output_psd_path, 'output_psd_path'));
  assertPsdExtension(outputPsdPath, 'output_psd_path');
  assertDistinctOutputPath(sourcePath, outputPsdPath, 'output_psd_path');

  const outputDir = raw.output_dir
    ? path.resolve(assertNonEmptyString(raw.output_dir, 'output_dir'))
    : path.dirname(outputPsdPath);

  if (!Array.isArray(raw.rois) || raw.rois.length === 0) {
    throw new Error('rois must be a non-empty array of normalized retouch regions');
  }

  const seenIds = new Set();
  const rois = raw.rois.map((roi, idx) => {
    assertSafeObjectKeys(roi, `rois[${idx}]`);
    const id = assertNonEmptyString(roi.id, `rois[${idx}].id`).replace(/[^A-Za-z0-9._-]+/g, '_');
    if (seenIds.has(id)) throw new Error(`Duplicate ROI id "${id}"`);
    seenIds.add(id);

    const mode = assertNonEmptyString(roi.mode, `rois[${idx}].mode`);
    if (!VALID_ROI_MODES.has(mode)) {
      throw new Error(`Invalid rois[${idx}].mode "${mode}"`);
    }

    const b = roi.bounds;
    if (!b || typeof b !== 'object') throw new Error(`rois[${idx}].bounds is required`);
    const x1 = assertBoundedNumber(b.x1, `rois[${idx}].bounds.x1`, 0, 1);
    const y1 = assertBoundedNumber(b.y1, `rois[${idx}].bounds.y1`, 0, 1);
    const x2 = assertBoundedNumber(b.x2, `rois[${idx}].bounds.x2`, 0, 1);
    const y2 = assertBoundedNumber(b.y2, `rois[${idx}].bounds.y2`, 0, 1);
    if (!(x1 < x2 && y1 < y2)) {
      throw new Error(`rois[${idx}].bounds requires 0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1`);
    }

    const shape = roi.shape ?? 'ellipse';
    if (!['ellipse', 'rectangle'].includes(shape)) {
      throw new Error(`Invalid rois[${idx}].shape "${shape}"`);
    }

    let sourcePoint = null;
    if (roi.source_point !== undefined && roi.source_point !== null) {
      sourcePoint = {
        x: assertBoundedNumber(roi.source_point.x, `rois[${idx}].source_point.x`, 0, 1),
        y: assertBoundedNumber(roi.source_point.y, `rois[${idx}].source_point.y`, 0, 1),
      };
    }
    if ((mode === 'clone_patch' || mode === 'fs_texture_clone') && !sourcePoint) {
      throw new Error(`rois[${idx}] mode "${mode}" requires explicit normalized source_point { x, y }`);
    }

    let curvePoints = null;
    if (roi.curve_points !== undefined && roi.curve_points !== null) {
      if (!Array.isArray(roi.curve_points) || roi.curve_points.length < 2) {
        throw new Error(`rois[${idx}].curve_points must have at least 2 [in, out] pairs`);
      }
      curvePoints = roi.curve_points.map((pt, pIdx) => {
        if (!Array.isArray(pt) || pt.length !== 2) {
          throw new Error(`rois[${idx}].curve_points[${pIdx}] must be [inVal, outVal]`);
        }
        return [
          Math.trunc(assertBoundedNumber(pt[0], `rois[${idx}].curve_points[${pIdx}][0]`, 0, 255)),
          Math.trunc(assertBoundedNumber(pt[1], `rois[${idx}].curve_points[${pIdx}][1]`, 0, 255)),
        ];
      });
    } else if (mode === 'curves') {
      curvePoints = [
        [0, 0],
        [128, 140],
        [255, 255],
      ];
    }

    let strokePoints = null;
    if (roi.stroke_points !== undefined && roi.stroke_points !== null) {
      if (!Array.isArray(roi.stroke_points) || roi.stroke_points.length < 2) {
        throw new Error(`rois[${idx}].stroke_points must have at least 2 normalized [x, y] points`);
      }
      strokePoints = roi.stroke_points.map((pt, pIdx) => {
        if (!Array.isArray(pt) || pt.length !== 2) {
          throw new Error(`rois[${idx}].stroke_points[${pIdx}] must be [x, y]`);
        }
        return [
          assertBoundedNumber(pt[0], `rois[${idx}].stroke_points[${pIdx}][0]`, 0, 1),
          assertBoundedNumber(pt[1], `rois[${idx}].stroke_points[${pIdx}][1]`, 0, 1),
        ];
      });
    }

    return {
      id,
      mode,
      bounds: { x1, y1, x2, y2 },
      shape,
      feather_px: assertBoundedNumber(roi.feather_px ?? 6, `rois[${idx}].feather_px`, 0, 60),
      strength: assertBoundedNumber(roi.strength ?? 22, `rois[${idx}].strength`, 1, 100),
      source_point: sourcePoint,
      curve_points: curvePoints,
      stroke_points: strokePoints,
      brush_diameter_px: assertBoundedNumber(roi.brush_diameter_px ?? 28, `rois[${idx}].brush_diameter_px`, 1, 500),
      brush_hardness_pct: assertBoundedNumber(roi.brush_hardness_pct ?? 0, `rois[${idx}].brush_hardness_pct`, 0, 100),
      blur_radius_px: assertBoundedNumber(roi.blur_radius_px ?? 4, `rois[${idx}].blur_radius_px`, 0.5, 40),
      crop_padding_norm: assertBoundedNumber(roi.crop_padding_norm ?? 0.04, `rois[${idx}].crop_padding_norm`, 0, 0.25),
      notes: typeof roi.notes === 'string' ? roi.notes : '',
    };
  });

  const fsCfg = raw.frequency_separation ?? {};
  const dbCfg = raw.dodge_burn ?? {};
  const dbBlend = dbCfg.blend_mode ?? 'soft_light';
  if (!['soft_light', 'overlay'].includes(dbBlend)) {
    throw new Error(`Invalid dodge_burn.blend_mode "${dbBlend}"`);
  }

  return {
    source_path: sourcePath,
    output_psd_path: outputPsdPath,
    output_dir: outputDir,
    expected_document_id:
      raw.expected_document_id === undefined
        ? null
        : Math.trunc(assertBoundedNumber(raw.expected_document_id, 'expected_document_id', 1, 1e9)),
    expected_document_name:
      raw.expected_document_name === undefined ? null : assertNonEmptyString(raw.expected_document_name, 'expected_document_name'),
    preserve_original_smart_object: raw.preserve_original_smart_object ?? true,
    frequency_separation: {
      enabled: Boolean(fsCfg.enabled ?? true),
      radius_px: assertBoundedNumber(fsCfg.radius_px ?? 6, 'frequency_separation.radius_px', 0.5, 50),
    },
    dodge_burn: {
      enabled: Boolean(dbCfg.enabled ?? true),
      blend_mode: dbBlend,
    },
    rois,
    export_100pct_crops: raw.export_100pct_crops ?? true,
    max_preview_dimension_px: Math.trunc(assertBoundedNumber(raw.max_preview_dimension_px ?? 1600, 'max_preview_dimension_px', 128, 8000)),
    verify_reopen: raw.verify_reopen ?? true,
  };
}

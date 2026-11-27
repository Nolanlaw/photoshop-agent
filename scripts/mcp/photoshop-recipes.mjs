import { runCapabilityCommand } from '../workflows/photoshop/ps-capability.mjs';
import { INPUT_SCHEMAS } from '../workflows/photoshop/lib/schemas.mjs';
import { runHairIsolationCommand } from '../workflows/photoshop/hair/ps-hair-isolation.mjs';
import { assertNoForbiddenKeys } from '../workflows/photoshop/hair/lib/schemas.mjs';

const dryRun = { type: 'boolean', default: false, description: 'Return the validated plan without contacting Photoshop.' };
const timeout = { type: 'integer', minimum: 1000, maximum: 600000 };
const commands = {
  photoshop_inspect_advanced: ['inspect', 'Inspect PSD identity, layer structure and Smart Object warp metadata.'],
  photoshop_local_retouch: ['local-retouch', 'Apply an editable, fixed-template retouch to a PSD copy.'],
  photoshop_mockup_batch: ['mockup-batch', 'Replace Smart Objects and export editable PSD mockups and previews.'],
  photoshop_mockup_quad: ['mockup-quad', 'Build a PSD mockup with an editable Smart Object fitted to four corners.'],
};

function validateEnvelope(input, properties) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Arguments must be an object');
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(properties, key)) throw new TypeError(`Unexpected argument ${key}`);
    const rule = properties[key];
    if (rule.type === 'boolean' && typeof input[key] !== 'boolean') throw new TypeError(`${key} must be boolean`);
    if (rule.type === 'integer' && (!Number.isInteger(input[key]) ||
        input[key] < rule.minimum || input[key] > rule.maximum)) {
      throw new TypeError(`${key} must be an integer within the declared range`);
    }
  }
}

function register(registry, name, description, schema, run, readOnlyHint = false) {
  registry.register(name, {
    tool: {
      name,
      description,
      inputSchema: { type: 'object', additionalProperties: false, ...schema },
      annotations: { readOnlyHint },
    },
    handler: async (args = {}) => {
      let payload;
      try {
        validateEnvelope(args, schema.properties);
        const result = await run(args);
        payload = result && typeof result === 'object' && !Array.isArray(result) ? result : { result };
      } catch (error) {
        payload = { ok: false, error: error.message };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
        structuredContent: payload,
        ...(payload.ok === false ? { isError: true } : {}),
      };
    },
  });
}

export function registerPhotoshopRecipes(registry, transport) {
  for (const [name, [command, description]] of Object.entries(commands)) {
    const schema = INPUT_SCHEMAS[command];
    const properties = { ...schema.properties, dry_run: dryRun, timeout_ms: timeout };
    if (command === 'mockup-batch') properties.per_sku_isolation = { type: 'boolean', default: false };
    register(registry, name, description, { ...schema, properties },
      ({ dry_run, timeout_ms, per_sku_isolation, ...rawInput }) => runCapabilityCommand({
        command, rawInput, dryRun: dry_run, timeoutMs: timeout_ms, perSkuIsolation: per_sku_isolation, transport,
      }), command === 'inspect');
  }

  register(registry, 'photoshop_hair_isolation',
    'Probe, isolate hair, import a local matte, or list models. The input object uses the matching hair workflow configuration.',
    {
      required: ['command'],
      properties: {
        command: { type: 'string', enum: ['probe', 'isolate', 'import-matte', 'models'] },
        input: { type: 'object', description: 'Native hair recipe parameters, including source_path and output_psd_path for edits.' },
        dry_run: dryRun,
        timeout_ms: timeout,
      },
    }, async ({ command, input = {}, dry_run = false, timeout_ms }) => {
      if (!['probe', 'isolate', 'import-matte', 'models'].includes(command)) throw new TypeError('Choose a hair recipe command');
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('input must be an object');
      assertNoForbiddenKeys(input);
      if (command === 'models' && Object.keys(input).length) throw new TypeError('models takes no input parameters');
      const result = await runHairIsolationCommand({
        command, input, dryRun: dry_run, timeoutMs: timeout_ms, emitJsx: dry_run, createTransport: () => transport,
      });
      return dry_run ? { ...result, dry_run: true } : result;
    });

  register(registry, 'photoshop_reconcile_pending',
    'Inspect the pending operation, lock, and last late receipt. Set consume to record a completed late receipt and clear quarantine.',
    { properties: { consume: { type: 'boolean', default: false }, dry_run: dryRun } },
    ({ consume = false, dry_run = false }) => transport.reconcilePending({ consume: consume && !dry_run }));

  return [...Object.keys(commands), 'photoshop_hair_isolation', 'photoshop_reconcile_pending'];
}

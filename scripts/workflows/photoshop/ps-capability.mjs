#!/usr/bin/env node
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PhotoshopNativeJsxTransport } from '../../photoshop-jsx-transport.mjs';
import {
  CURRENT_WHITELIST_TOOLS,
  INPUT_SCHEMAS,
  RECOMMENDED_WHITELIST_ADDITIONS,
  assertDistinctOutputPath,
  assertPsdExtension,
  normalizeComparePath,
  validateInspectInput,
  validateLocalRetouchInput,
  validateMockupBatchInput,
  validateMockupQuadInput,
} from './lib/schemas.mjs';
import {
  buildBatchMockupReplaceJsx,
  buildInspectDocumentJsx,
  buildQuadMockupBuilderJsx,
} from './lib/jsx-mockup.mjs';
import { buildLocalRetouchJsx } from './lib/jsx-retouch.mjs';

const ASSET_EXTS = new Set(['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.psd', '.psb', '.webp']);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

export function formatHelp(command = null) {
  if (command && INPUT_SCHEMAS[command]) {
    return [
      `Photoshop 2025 (26.8) Native Fixed-Template Wrapper — subcommand: ${command}`,
      '',
      `Usage:`,
      `  node scripts/workflows/photoshop/ps-capability.mjs ${command} --input <config.json> [options]`,
      '',
      'Common Options:',
      '  --input <path>             Required JSON input matching schema (validated strictly before JSX emit)',
      '  --output-report <path>     Write execution receipt JSON to file in addition to stdout',
      '  --dry-run                  Validate schema & output fixed JSX template + normalized plan (does NOT launch Photoshop)',
      '  --emit-jsx <path>          Write generated fixed JSX to file (only allowed under --dry-run / inspection)',
      '  --timeout-ms <ms>          PhotoshopNativeJsxTransport timeout (1000..600000, default 120000)',
      ...(command === 'mockup-batch'
        ? [
            '  --per-sku-isolation        Execute one isolated transport call per SKU and flush reconcile_manifest after each SKU',
          ]
        : []),
      '',
      `JSON Schema (${command}):`,
      JSON.stringify(INPUT_SCHEMAS[command], null, 2),
      '',
      'Safety Guarantees:',
      '  - Arbitrary code/script execution (photoshop_execute_script) is permanently disabled.',
      '  - Every Save is Save-As to a distinct path; source PSD/images are never overwritten.',
      '  - Retouch creative/aesthetic quality is NOT auto-validated by schema or template checks.',
    ].join('\n');
  }

  return [
    'Photoshop 2025 (26.8) Native Advanced Mockup & Local Retouching Capability CLI',
    '',
    'Usage:',
    '  node scripts/workflows/photoshop/ps-capability.mjs <command> [options]',
    '',
    'Commands:',
    '  inspect        Verify target document path, id, bit depth, layer stack, bevel/mask & smartObjectMore warp metadata',
    '  mockup-batch   Batch Smart Object swap -> Save-As editable PSD + preview + reopen check + per-SKU reconciliation',
    '  mockup-quad    Build editable packaging mockup from base photo + reference quad + AM warp + clipped highlight/shadow',
    '  local-retouch  8/16-bit aware FS + local ROI Content-Aware/source-clone/Dodge&Burn/masked Curves/hair-edge + 100% crops',
    '  schema         Print exact JSON Schemas and MCP PHOTOSHOP_TOOL_WHITELIST additions (`--command <name>`)',
    '  help           Show help (`--command <name>` or `<subcommand> --help`)',
    '',
    'Safety & Scope Guardrails:',
    '  - Reuses scripts/photoshop-jsx-transport.mjs (PhotoshopNativeJsxTransport, PS 26.8 check, pending.json lock/quarantine).',
    '  - Fixed-template JSX ONLY; no arbitrary script evaluation (`photoshop_execute_script` stays excluded).',
    '  - Strict Save-As policy: refuses any output path equal to source/template/asset paths.',
    '  - Scope limit: offline checks verify CLI, schemas, JSX generation, and mock transport; live PS execution is run by Main.',
    '  - Creative judgment of automated retouching is NOT validated.',
  ].join('\n');
}

function parseArgs(argv) {
  const args = [...argv];
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    return { command: 'help', subHelpFor: null, flags: {} };
  }
  const command = args.shift();
  const flags = {};
  let wantHelp = false;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--help' || token === '-h') {
      wantHelp = true;
      continue;
    }
    if (!token.startsWith('--')) {
      throw new Error(`Unexpected positional argument "${token}". Use --help for usage.`);
    }
    const key = token.slice(2);
    if (key === 'dry-run' || key === 'per-sku-isolation') {
      flags[key] = true;
    } else {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new Error(`Flag --${key} requires a value`);
      }
      flags[key] = next;
      i++;
    }
  }
  if (command === 'help') {
    return { command: 'help', subHelpFor: flags.command ?? null, flags };
  }
  if (wantHelp) {
    return { command: 'help', subHelpFor: command, flags };
  }
  return { command, subHelpFor: null, flags };
}

export async function resolveBatchAssetsFromDir(cfg) {
  if (cfg.items && cfg.items.length > 0) return cfg;
  if (!cfg.assets_dir) throw new Error('mockup-batch requires non-empty `items` or `assets_dir`');
  const entries = await readdir(cfg.assets_dir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && ASSET_EXTS.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
  if (files.length === 0) {
    throw new Error(`No supported assets found in assets_dir: ${cfg.assets_dir}`);
  }
  const seen = new Set();
  const items = files.map((file) => {
    const assetPath = path.resolve(cfg.assets_dir, file);
    const base = path.basename(file, path.extname(file)).replace(/[^A-Za-z0-9._-]+/g, '_');
    const outPsd = path.resolve(cfg.output_dir, `${base}.psd`);
    const previewExt = cfg.preview_format === 'PNG' ? '.png' : '.jpg';
    const previewPath = path.resolve(cfg.output_dir, `${base}-preview${previewExt}`);
    assertPsdExtension(outPsd, `expanded item ${base}.output_psd_path`);
    assertDistinctOutputPath(cfg.template_psd_path, outPsd, `expanded item ${base}.output_psd_path`);
    assertDistinctOutputPath(assetPath, outPsd, `expanded item ${base}.output_psd_path vs asset`);
    const norm = normalizeComparePath(outPsd);
    if (seen.has(norm)) throw new Error(`Duplicate generated SKU PSD name: ${outPsd}`);
    seen.add(norm);
    return { sku: base, asset_path: assetPath, output_psd_path: outPsd, preview_path: previewPath };
  });
  return { ...cfg, items };
}

export function createTransport(transportOverride = null, stateDir = null) {
  if (transportOverride) return transportOverride;
  return new PhotoshopNativeJsxTransport({
    state: stateDir ?? path.join(REPO_ROOT, 'runtime', 'photoshop', 'transport'),
  });
}

export async function runCapabilityCommand({
  command,
  rawInput,
  dryRun = false,
  perSkuIsolation = false,
  emitJsxPath = null,
  timeoutMs = 120000,
  transport = null,
}) {
  if (command === 'schema') {
    return {
      ok: true,
      command: 'schema',
      schemas: INPUT_SCHEMAS,
      current_whitelist_tools: CURRENT_WHITELIST_TOOLS,
      recommended_whitelist_additions: RECOMMENDED_WHITELIST_ADDITIONS,
      explicitly_forbidden_tools: ['photoshop_execute_script'],
    };
  }

  let validated;
  let jsx;
  if (command === 'inspect') {
    validated = validateInspectInput(rawInput);
    jsx = buildInspectDocumentJsx(validated);
  } else if (command === 'mockup-batch') {
    validated = await resolveBatchAssetsFromDir(validateMockupBatchInput(rawInput));
    jsx = buildBatchMockupReplaceJsx(validated);
  } else if (command === 'mockup-quad') {
    validated = validateMockupQuadInput(rawInput);
    jsx = buildQuadMockupBuilderJsx(validated);
  } else if (command === 'local-retouch') {
    validated = validateLocalRetouchInput(rawInput);
    jsx = buildLocalRetouchJsx(validated);
  } else {
    throw new Error(`Unknown command "${command}". Run with --help to list commands.`);
  }

  if (emitJsxPath) {
    const resolvedEmit = path.resolve(emitJsxPath);
    await mkdir(path.dirname(resolvedEmit), { recursive: true });
    await writeFile(resolvedEmit, jsx, 'utf8');
  }

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      command,
      validated_input: validated,
      generated_jsx_bytes: Buffer.byteLength(jsx, 'utf8'),
      generated_jsx: jsx,
      emit_jsx_path: emitJsxPath ? path.resolve(emitJsxPath) : null,
      creative_judgment_validated: command === 'local-retouch' ? false : undefined,
    };
  }

  const tx = createTransport(transport);

  if (command === 'mockup-batch' && perSkuIsolation) {
    const itemReports = [];
    let verifiedCount = 0;
    let failedCount = 0;
    let templateDocMeta = null;
    for (const item of validated.items) {
      const singleCfg = { ...validated, items: [item], continue_on_item_error: true };
      const singleJsx = buildBatchMockupReplaceJsx(singleCfg);
      let itemResult;
      try {
        const res = await tx.execute(singleJsx, timeoutMs);
        if (!templateDocMeta && res?.template_document) templateDocMeta = res.template_document;
        const entry = Array.isArray(res?.items) && res.items[0] ? res.items[0] : null;
        if (entry) {
          itemResult = entry;
        } else {
          itemResult = {
            sku: item.sku,
            asset_path: item.asset_path,
            output_psd_path: item.output_psd_path,
            preview_path: item.preview_path,
            status: 'failed',
            reopen_verified: false,
            error: res?.error || 'Missing item receipt from Photoshop transport',
          };
        }
      } catch (err) {
        itemResult = {
          sku: item.sku,
          asset_path: item.asset_path,
          output_psd_path: item.output_psd_path,
          preview_path: item.preview_path,
          status: 'failed',
          reopen_verified: false,
          error: String(err?.message || err),
        };
      }
      if (itemResult.status === 'verified') verifiedCount++;
      else failedCount++;
      itemReports.push(itemResult);

      if (validated.reconcile_manifest_path) {
        await mkdir(path.dirname(validated.reconcile_manifest_path), { recursive: true });
        await writeFile(
          validated.reconcile_manifest_path,
          JSON.stringify(
            {
              template_psd_path: validated.template_psd_path,
              smart_object_layer_name: validated.smart_object_layer_name,
              template_document: templateDocMeta,
              total_items: validated.items.length,
              processed_items: itemReports.length,
              verified_count: verifiedCount,
              failed_count: failedCount,
              items: itemReports,
            },
            null,
            2
          ),
          'utf8'
        );
      }
      if (itemResult.status === 'failed' && !validated.continue_on_item_error) break;
    }

    return {
      ok: failedCount === 0,
      partial_failure: verifiedCount > 0 && failedCount > 0,
      command: 'mockup-batch',
      per_sku_isolation: true,
      reconcile_manifest_path: validated.reconcile_manifest_path,
      template_document: templateDocMeta,
      total_items: validated.items.length,
      verified_count: verifiedCount,
      failed_count: failedCount,
      items: itemReports,
    };
  }

  const receipt = await tx.execute(jsx, timeoutMs);
  if (command === 'mockup-batch' && validated.reconcile_manifest_path) {
    await mkdir(path.dirname(validated.reconcile_manifest_path), { recursive: true });
    await writeFile(validated.reconcile_manifest_path, JSON.stringify(receipt, null, 2), 'utf8');
  }
  return receipt;
}

export async function executeCliArgv(argv, io = { writeOut: (s) => process.stdout.write(s) }) {
  const { command, subHelpFor, flags } = parseArgs(argv);
  if (command === 'help') {
    io.writeOut(formatHelp(subHelpFor) + '\n');
    return 0;
  }
  if (command === 'schema') {
    const out = flags.command
      ? {
          ok: true,
          command: 'schema',
          target: flags.command,
          schema: INPUT_SCHEMAS[flags.command] ?? null,
          recommended_whitelist_additions: RECOMMENDED_WHITELIST_ADDITIONS,
          explicitly_forbidden_tools: ['photoshop_execute_script'],
        }
      : await runCapabilityCommand({ command: 'schema', rawInput: {} });
    if (flags.command && !out.schema) {
      throw new Error(`Unknown schema target "${flags.command}"`);
    }
    io.writeOut(JSON.stringify(out, null, 2) + '\n');
    return 0;
  }

  if (!flags.input) {
    throw new Error(`Missing required --input <config.json> for command "${command}"`);
  }
  const rawJson = JSON.parse(await readFile(path.resolve(flags.input), 'utf8'));
  const timeoutMs = flags['timeout-ms'] ? Number(flags['timeout-ms']) : 120000;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 600000) {
    throw new Error(`--timeout-ms must be within 1000..600000 (got ${flags['timeout-ms']})`);
  }

  const result = await runCapabilityCommand({
    command,
    rawInput: rawJson,
    dryRun: Boolean(flags['dry-run']),
    perSkuIsolation: Boolean(flags['per-sku-isolation']),
    emitJsxPath: flags['emit-jsx'] ?? null,
    timeoutMs,
  });

  if (flags['output-report']) {
    const reportPath = path.resolve(flags['output-report']);
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, JSON.stringify(result, null, 2), 'utf8');
  }
  io.writeOut(JSON.stringify(result, null, 2) + '\n');
  return result && result.ok === false ? 1 : 0;
}

const isDirectEntry =
  process.argv[1] && normalizeComparePath(process.argv[1]) === normalizeComparePath(fileURLToPath(import.meta.url));
if (isDirectEntry) {
  executeCliArgv(process.argv.slice(2))
    .then((code) => {
      if (code !== 0) process.exitCode = code;
    })
    .catch((err) => {
      process.stderr.write(
        JSON.stringify({ ok: false, error: String(err?.message || err) }, null, 2) + '\n'
      );
      process.exitCode = 1;
    });
}

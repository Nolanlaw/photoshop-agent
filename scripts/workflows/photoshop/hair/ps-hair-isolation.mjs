#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  DEFAULT_PHOTOSHOP_PATH,
  PhotoshopNativeJsxTransport,
} from '../../../photoshop-jsx-transport.mjs';
import { buildHairIsolationJsx, buildProbeHairCapabilityJsx } from './lib/jsx-hair-isolation.mjs';
import { getMattingModelCatalog, getRecommendedMattingModel } from './lib/model-catalog.mjs';
import {
  FORBIDDEN_PAYLOAD_KEYS,
  INPUT_SCHEMAS,
  RECOMMENDED_WHITELIST_ADDITIONS,
  SchemaValidationError,
  assertDistinctOutputPaths,
  normalizeComparePath,
  toAbsoluteWindowsPath,
  validateImportMatteInput,
  validateIsolateInput,
  validateProbeInput,
} from './lib/schemas.mjs';

export function formatHelp() {
  return [
    'Photoshop 26.8 Fixed-Template Complex Hair Isolation CLI',
    '',
    'Usage:',
    '  node ps-hair-isolation.mjs <command> [options]',
    '',
    'Commands:',
    '  probe          Guarded local capability probe (PS 26.8, autoCutout, smartBrushWorkspace, applyImageEvent)',
    '  isolate        Fixed-template local hair isolation -> Hair_Isolation_Group + Save-As PSD + exports',
    '  import-matte   Deterministic external grayscale/alpha PNG matte import via applyImageEvent',
    '  schema         Print strict JSON input schemas, forbidden keys, and ps-capability whitelist additions',
    '  models         Print Windows CPU ONNX fallback model comparison & verified metadata',
    '  help           Show this help text',
    '',
    'Options:',
    '  --input <path>           JSON input file path (defaults to {} for probe)',
    '  --output-report <path>   Optional JSON output report file path',
    '  --dry-run                Validate schema & build JSX without running Photoshop',
    '  --emit-jsx               Include generated ES3 JSX in output (use with --dry-run)',
    '  --timeout-ms <ms>        Transport timeout override (1000..600000)',
    '  --photoshop-path <path>  Override Photoshop.exe path',
    '  -h, --help               Show help',
  ].join('\n');
}

export function parseCliArgs(argv) {
  const args = Array.isArray(argv) ? [...argv] : [];
  if (args.length === 0 || args[0] === 'help' || args[0] === '--help' || args[0] === '-h') {
    return { command: 'help', flags: {} };
  }
  const command = args.shift();
  const validCommands = new Set(['probe', 'isolate', 'import-matte', 'schema', 'models', 'help']);
  if (!validCommands.has(command)) {
    throw new SchemaValidationError(`Unknown command "${command}". Expected one of: probe, isolate, import-matte, schema, models, help.`);
  }
  const flags = {
    inputPath: null,
    outputReportPath: null,
    dryRun: false,
    emitJsx: false,
    timeoutMs: undefined,
    photoshopPath: undefined,
  };
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--help' || token === '-h') {
      return { command: 'help', flags };
    }
    if (token === '--dry-run') {
      flags.dryRun = true;
      continue;
    }
    if (token === '--emit-jsx') {
      flags.emitJsx = true;
      continue;
    }
    if (token === '--input') {
      const next = args[++i];
      if (!next) throw new SchemaValidationError('--input requires a file path.');
      flags.inputPath = next;
      continue;
    }
    if (token === '--output-report') {
      const next = args[++i];
      if (!next) throw new SchemaValidationError('--output-report requires a file path.');
      flags.outputReportPath = next;
      continue;
    }
    if (token === '--timeout-ms') {
      const raw = args[++i];
      if (!raw) throw new SchemaValidationError('--timeout-ms requires an integer value.');
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed < 1000 || parsed > 600000) {
        throw new SchemaValidationError('--timeout-ms must be an integer between 1000 and 600000.');
      }
      flags.timeoutMs = parsed;
      continue;
    }
    if (token === '--photoshop-path') {
      const next = args[++i];
      if (!next) throw new SchemaValidationError('--photoshop-path requires a file path.');
      flags.photoshopPath = next;
      continue;
    }
    throw new SchemaValidationError(`Unknown argument "${token}".`);
  }
  return { command, flags };
}

function validateAndCompile(command, rawInput, timeoutOverride) {
  let config;
  let jsx;
  if (command === 'probe') {
    config = validateProbeInput(rawInput);
    if (timeoutOverride !== undefined) {
      config.timeout_ms = timeoutOverride;
    }
    jsx = buildProbeHairCapabilityJsx(config);
  } else if (command === 'isolate') {
    config = validateIsolateInput(rawInput);
    if (timeoutOverride !== undefined) {
      config.timeout_ms = timeoutOverride;
    }
    jsx = buildHairIsolationJsx(config);
  } else if (command === 'import-matte') {
    config = validateImportMatteInput(rawInput);
    if (timeoutOverride !== undefined) {
      config.timeout_ms = timeoutOverride;
    }
    jsx = buildHairIsolationJsx(config);
  } else {
    throw new SchemaValidationError(`Command "${command}" does not compile JSX.`);
  }
  return { config, jsx };
}

export async function runHairIsolationCommand(options = {}) {
  const command = options.command;
  if (command === 'help') {
    return { ok: true, command: 'help', help: formatHelp() };
  }
  if (command === 'schema') {
    return {
      ok: true,
      command: 'schema',
      forbiddenPayloadKeys: FORBIDDEN_PAYLOAD_KEYS,
      recommendedWhitelistAdditions: RECOMMENDED_WHITELIST_ADDITIONS,
      schemas: INPUT_SCHEMAS,
    };
  }
  if (command === 'models') {
    return {
      ok: true,
      command: 'models',
      recommended: getRecommendedMattingModel(),
      catalog: getMattingModelCatalog(),
    };
  }

  const rawInput = options.input && typeof options.input === 'object' ? options.input : {};
  const { config, jsx } = validateAndCompile(command, rawInput, options.timeoutMs);

  if (options.outputReportPath && (command === 'isolate' || command === 'import-matte')) {
    const resolvedReport = toAbsoluteWindowsPath(options.outputReportPath);
    const protectedInputs = [
      ['source_path', config.source_path],
      [command === 'import-matte' ? 'matte_path' : 'fallback_matte_path', config.fallback_matte_path],
    ];
    for (const [label, inp] of protectedInputs) {
      if (inp && normalizeComparePath(inp) === normalizeComparePath(resolvedReport)) {
        throw new SchemaValidationError(
          `--output-report ("${resolvedReport}") collides with protected ${label}.`,
        );
      }
    }
    assertDistinctOutputPaths(protectedInputs, [
      ['output_psd_path', config.output_psd_path],
      ['output_report_path', resolvedReport],
    ]);
  }

  const jsxSha256 = crypto.createHash('sha256').update(jsx, 'utf8').digest('hex');

  if (options.dryRun) {
    const payload = {
      ok: true,
      dryRun: true,
      command,
      validatedConfig: config,
      jsxByteLength: Buffer.byteLength(jsx, 'utf8'),
      jsxSha256,
    };
    if (options.emitJsx) {
      payload.jsx = jsx;
    }
    return payload;
  }

  const createTransport =
    typeof options.createTransport === 'function'
      ? options.createTransport
      : (tOpts) => new PhotoshopNativeJsxTransport(tOpts);

  const transport = createTransport({
    photoshopPath: options.photoshopPath || DEFAULT_PHOTOSHOP_PATH,
    state: options.transportStateDir,
    lockFile: options.lockFile,
    quarantineFile: options.quarantineFile,
    mockRunner: options.mockRunner,
    mockRunning: options.mockRunning,
    pollIntervalMs: options.pollIntervalMs,
  });

  const psResult = await transport.execute(jsx, config.timeout_ms);
  const needsReopen = command !== 'probe' && config.verify_reopen;
  const reopened = !needsReopen || psResult?.persistence?.verified === true;
  return {
    ok: Boolean(psResult && psResult.ok !== false && reopened),
    ...(!reopened ? { error: 'The saved Photoshop layer and mask could not be verified after reopening.' } : {}),
    dryRun: false,
    command,
    validatedConfig: config,
    jsxByteLength: Buffer.byteLength(jsx, 'utf8'),
    jsxSha256,
    result: psResult,
  };
}

export async function executeCliArgv(argv, io = {}) {
  const stdout = io.stdout || ((msg) => process.stdout.write(`${msg}\n`));
  const stderr = io.stderr || ((msg) => process.stderr.write(`${msg}\n`));

  try {
    const { command, flags } = parseCliArgs(argv);
    if (command === 'help') {
      const text = formatHelp();
      stdout(text);
      return { exitCode: 0, output: { ok: true, command: 'help' } };
    }

    let rawInput = {};
    if (command === 'probe' || command === 'isolate' || command === 'import-matte') {
      if (flags.inputPath) {
        const text = await fs.readFile(flags.inputPath, 'utf8');
        rawInput = JSON.parse(text);
      } else if (command !== 'probe') {
        throw new SchemaValidationError(`Command "${command}" requires --input <json-file>.`);
      }
    }

    const result = await runHairIsolationCommand({
      command,
      input: rawInput,
      dryRun: flags.dryRun,
      emitJsx: flags.emitJsx,
      timeoutMs: flags.timeoutMs,
      photoshopPath: flags.photoshopPath,
      outputReportPath: flags.outputReportPath,
      createTransport: io.createTransport,
      transportStateDir: io.transportStateDir,
      lockFile: io.lockFile,
      quarantineFile: io.quarantineFile,
      mockRunner: io.mockRunner,
      mockRunning: io.mockRunning,
      pollIntervalMs: io.pollIntervalMs,
    });

    if (flags.outputReportPath) {
      const absOut = path.resolve(flags.outputReportPath);
      await fs.mkdir(path.dirname(absOut), { recursive: true });
      await fs.writeFile(absOut, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    }

    stdout(JSON.stringify(result, null, 2));
    return { exitCode: result.ok ? 0 : 1, output: result };
  } catch (err) {
    const failure = {
      ok: false,
      errorType: err?.name || 'Error',
      error: err?.message || String(err),
    };
    stderr(JSON.stringify(failure, null, 2));
    return { exitCode: 1, output: failure };
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  const { exitCode } = await executeCliArgv(process.argv.slice(2));
  process.exitCode = exitCode;
}

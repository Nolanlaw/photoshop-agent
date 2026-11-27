import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '../runtime/photoshop/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js';
import { StdioClientTransport } from '../runtime/photoshop/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js';
import { PhotoshopNativeJsxTransport } from '../scripts/photoshop-jsx-transport.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const recipes = [
  'photoshop_reconcile_pending', 'photoshop_inspect_advanced', 'photoshop_local_retouch',
  'photoshop_mockup_batch', 'photoshop_mockup_quad', 'photoshop_hair_isolation',
  'photoshop_acr_smart_filter', 'photoshop_blend_if_and_styles', 'photoshop_luminosity_masks_and_channels',
  'photoshop_vector_path_and_typography', 'photoshop_color_preflight_and_print', 'photoshop_daemon_control',
  'photoshop_selection_and_mask_ops', 'photoshop_adjustment_layers_and_lut', 'photoshop_warp_and_displace',
  'photoshop_stack_actions_and_batch', 'photoshop_timeline_and_stroke_handoff',
];
const coreWhitelist = [
  'photoshop_ping', 'photoshop_get_state', 'photoshop_open_image', 'photoshop_close_document',
  'photoshop_save_document', 'photoshop_get_document_info', 'photoshop_get_layers',
  'photoshop_select_layer_by_name', 'photoshop_update_text_content', 'photoshop_export_as',
];
const identify = pid => ({ pid, creationDate: '2026-11-26T12:00:00.0000000Z' });

async function publish(path, value) {
  await writeFile(path + '.partial', value);
  await rename(path + '.partial', path);
}

test('probe caches only live verified PIDs and clears its cache on errors and timeouts', async t => {
  const state = await mkdtemp(join(tmpdir(), 'ps-phase0-cache-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  let probes = 0;
  let activePid = 40001;
  let receipt = '({ok:true})';
  const transport = new PhotoshopNativeJsxTransport({
    state, pollIntervalMs: 10,
    probeIdentity: async () => { probes++; return identify(activePid); },
    isPidAlive: pid => pid === activePid,
    mockRunner: ({ receiptPath }) => receipt && publish(receiptPath, receipt),
  });
  assert.equal(await transport.isRunning(), true);
  assert.equal(await transport.ensureConnection(), true);
  assert.equal(probes, 1);
  assert.equal(transport.hostIdentity.creationDate, identify(activePid).creationDate);
  activePid++;
  assert.equal(await transport.isRunning(), true);
  assert.equal(probes, 2);
  assert.equal((await transport.execute('fixture', 1000)).ok, true);
  assert.equal(probes, 2);
  receipt = 'ERROR: injected failure';
  await assert.rejects(transport.execute('fixture', 1000), /injected failure/);
  assert.equal(await transport.isRunning(), true);
  assert.equal(probes, 3);
  receipt = null;
  await assert.rejects(transport.execute('fixture', 1000), /Script execution timeout/);
  assert.equal(await transport.isRunning(), true);
  assert.equal(probes, 4);
});

test('probe TTL expiry and zero-TTL opt-out trigger full identity checks', async () => {
  for (const ttl of [0, 30]) {
    let probes = 0;
    const transport = new PhotoshopNativeJsxTransport({
      probeCacheTtlMs: ttl,
      probeIdentity: async () => { probes++; return identify(40001); },
      isPidAlive: () => true,
    });
    assert.equal(await transport.isRunning(), true);
    assert.equal(await transport.isRunning(), true);
    assert.equal(probes, ttl === 0 ? 2 : 1);
    if (ttl > 0) {
      await sleep(ttl + 20);
      assert.equal(await transport.isRunning(), true);
      assert.equal(probes, 2);
    }
  }
});

test('inspect and explicit reconciliation consume only a published late receipt', async t => {
  const state = await mkdtemp(join(tmpdir(), 'ps-phase0-reconcile-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  let executions = 0;
  const transport = new PhotoshopNativeJsxTransport({
    state, mockRunning: true, pollIntervalMs: 10,
    mockRunner: async ({ receiptPath }) => {
      executions++;
      await writeFile(receiptPath + '.partial', '({executions:1})');
    },
  });
  await assert.rejects(transport.execute('fixture', 1000), /Script execution timeout/);
  const inspected = await transport.inspectPending();
  assert.equal(inspected.receipt_ready, false);
  assert.equal(inspected.lock, null);
  assert.equal((await transport.reconcilePending({ consume: true })).consumed, false);
  await rename(inspected.pending.receiptPath + '.partial', inspected.pending.receiptPath);
  assert.equal((await transport.reconcilePending()).receipt_ready, true);
  assert.equal((await transport.inspectPending()).last_late_receipt, null);
  await transport.acquireLock('active-test-owner', 1000);
  const busy = await transport.reconcilePending({ consume: true });
  assert.equal(busy.lock.state, 'active');
  assert.equal(busy.consumed, false);
  await transport.releaseLock('active-test-owner');
  const result = await transport.reconcilePending({ consume: true });
  assert.equal(result.consumed, true);
  assert.equal(result.pending, null);
  assert.equal(result.lock, null);
  assert.equal(result.last_late_receipt, '({executions:1})');
  assert.equal(await readFile(join(state, 'last-late-receipt.txt'), 'utf8'), result.receipt);
  assert.equal((await transport.reconcilePending({ consume: true })).consumed, false);
  await assert.rejects(access(inspected.pending.receiptPath), { code: 'ENOENT' });
  assert.equal(executions, 1);
});

async function useServer(state, includeLocal, use, whitelist = ['photoshop_ping', 'photoshop_inspect_advanced']) {
  const launch = [
    "import { startServer } from './scripts/photoshop-mcp-local.mjs';",
    'await startServer({state:process.env.PHASE0_TRANSPORT_STATE, mockRunning:false,',
    'mockRunner: async () => { throw new Error("Unexpected Photoshop dispatch"); }});',
  ].join('\n');
  const transport = new StdioClientTransport({
    command: process.execPath, args: ['--input-type=module', '-e', launch], cwd, stderr: 'pipe',
    env: {
      ...process.env, PHOTOSHOP_MCP_HOME: join(state, 'home'), PHASE0_TRANSPORT_STATE: join(state, 'transport'),
      PHOTOSHOP_TOOL_WHITELIST: [...whitelist, 'photoshop_execute_script'].join(','),
      PHOTOSHOP_INCLUDE_LOCAL_RECIPES: includeLocal ? '1' : '0',
    },
  });
  const client = new Client({ name: 'photoshop-phase0', version: '1' });
  const errors = [];
  client.onerror = error => errors.push(error.message);
  let stderr = '';
  transport.stderr?.on('data', chunk => { stderr += chunk; });
  try {
    await client.connect(transport);
    await use(client);
    assert.deepEqual(errors, []);
  } catch (error) {
    throw new Error(`${error.message}\n${stderr}`, { cause: error });
  } finally {
    await client.close();
  }
}

test('Photoshop MCP stdio enforces its whitelist and lists 17 local recipes', async t => {
  const state = await mkdtemp(join(tmpdir(), 'ps-phase0-stdio-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  await useServer(state, false, async client => {
    const names = (await client.listTools()).tools.map(t => t.name).sort();
    assert.deepEqual(names, ['photoshop_inspect_advanced', 'photoshop_ping']);
  });
  await useServer(state, true, async client => {
    const names = (await client.listTools()).tools.map(tool => tool.name);
    assert.equal(recipes.length, 17);
    assert.equal(names.length, 27);
    assert.deepEqual(names.sort(), [...coreWhitelist, ...recipes].sort());
  }, coreWhitelist);
  await useServer(state, true, async client => {
    const names = (await client.listTools()).tools.map(t => t.name).sort();
    assert.deepEqual(names, ['photoshop_ping', ...recipes].sort());
    const template = join(state, 'template.psd');
    const source = join(state, 'photo.png');
    const matte = join(state, 'matte.png');
    const call = async (name, args) => {
      const result = await client.callTool({ name, arguments: { dry_run: true, ...args } });
      assert.equal(Boolean(result.isError), false, JSON.stringify(result));
      return result.structuredContent ?? JSON.parse(result.content[0].text);
    };
    const fixturePlans = [
      ['photoshop_inspect_advanced', { template_path: template }, 'inspect'],
      ['photoshop_local_retouch', {
        source_path: source, output_psd_path: join(state, 'retouched.psd'),
        rois: [{ id: 'dodge', mode: 'dodge', bounds: { x1: 0.2, y1: 0.2, x2: 0.4, y2: 0.4 } }],
      }, 'local-retouch'],
      ['photoshop_mockup_batch', {
        template_psd_path: template, smart_object_layer_name: 'SO_Label',
        items: [{ sku: '001', asset_path: source, output_psd_path: join(state, 'SKU001.psd') }],
      }, 'mockup-batch'],
      ['photoshop_mockup_quad', {
        base_image_path: source, output_psd_path: join(state, 'quad.psd'),
        quad: { tl: [0.2, 0.2], tr: [0.8, 0.2], br: [0.8, 0.8], bl: [0.2, 0.8] },
      }, 'mockup-quad'],
    ];
    for (const [name, arguments_, command] of fixturePlans) {
      const plan = await call(name, arguments_);
      assert.equal(plan.dry_run, true);
      assert.equal(plan.command, command);
      assert.equal(plan.generated_jsx_bytes, Buffer.byteLength(plan.generated_jsx));
      assert.ok(plan.generated_jsx_bytes > 100 && plan.validated_input);
    }
    for (const [command, input] of [
      ['probe', { source_path: source }],
      ['isolate', { source_path: source, output_psd_path: join(state, 'isolated.psd') }],
      ['import-matte', { source_path: source, matte_path: matte, output_psd_path: join(state, 'matted.psd') }],
    ]) {
      const hair = await call('photoshop_hair_isolation', { command, input });
      assert.equal(hair.dry_run, true);
      assert.equal(hair.jsxByteLength, Buffer.byteLength(hair.jsx));
      assert.ok(hair.jsxSha256 && hair.validatedConfig);
    }
    const models = await call('photoshop_hair_isolation', { command: 'models' });
    assert.equal(models.command, 'models');
    assert.ok(models.catalog && models.recommended);
    const observed = await call('photoshop_reconcile_pending', { consume: true });
    assert.deepEqual([observed.pending, observed.lock, observed.consumed], [null, null, false]);
    await assert.rejects(access(join(state, 'transport')), { code: 'ENOENT' });
    const malformed = await client.callTool({
      name: 'photoshop_inspect_advanced', arguments: { template_path: template, dry_run: 'true' },
    });
    assert.equal(malformed.isError, true);
    const forbidden = await client.callTool({
      name: 'photoshop_execute_script', arguments: { script: 'throw "must not dispatch";' },
    }).catch(error => ({ isError: true, content: [{ text: error.message }] }));
    assert.equal(forbidden.isError, true);
    t.diagnostic(`stdio listed ${names.length} tools with ${recipes.length} local recipes and no arbitrary script execution`);
  });
});

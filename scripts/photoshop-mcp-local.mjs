/**
 * scripts/photoshop-mcp-local.mjs
 *
 * ESM Adapter Launcher for @alisaitteke/photoshop-mcp 1.7.38 on Windows.
 *
 * Guarantees:
 * 1. Fixed version check: strictly validates @alisaitteke/photoshop-mcp pinned version 1.7.38.
 * 2. Reuses official upstream MCP tools and JSON-RPC protocol transparently.
 * 3. Enforces ANALYTICS_DISABLED=1 and PHOTOSHOP_MCP_NO_LAUNCH=1 (preventing automatic Photoshop launch).
 * 4. Routes fixed requests through the local Photoshop transport, preserving the executor contract.
 * 5. Fixed host path pointing to C:/Program Files/Adobe/Adobe Photoshop 2025/Photoshop.exe.
 * 6. Hard-disables arbitrary script execution API (unregisters photoshop_execute_script).
 * 7. Supports optional tool subset whitelisting (PHOTOSHOP_TOOL_WHITELIST).
 * 8. Zero stdout pollution for clean MCP stdio transport.
 */

import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { PhotoshopMCPServer } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/core/server.js';
import { DEFAULT_PHOTOSHOP_PATH } from './photoshop-jsx-transport.mjs';
import { PhotoshopTransportRouter } from './photoshop-transport-router.mjs';
import { Logger } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/logger.js';
import { registerPhotoshopRecipes } from './mcp/photoshop-recipes.mjs';
import { registerPhotoshopProTools } from './mcp/photoshop-pro-tools.mjs';
import { registerPhotoshopTailTools } from './mcp/photoshop-tail-tools.mjs';

export const REQUIRED_MCP_VERSION = '1.7.38';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, '..');

const logger = new Logger('PhotoshopMcpLocal');

/**
 * Verify upstream pinned version against package.json and upstream-pins.json.
 * @throws {Error} if version mismatch detected.
 */
export function checkVersion() {
  const pkgPath = resolve(ROOT_DIR, 'runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/package.json');
  if (!existsSync(pkgPath)) {
    throw new Error(`Cannot find @alisaitteke/photoshop-mcp package.json at: ${pkgPath}`);
  }

  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (pkg.version !== REQUIRED_MCP_VERSION) {
    throw new Error(
      `Version mismatch: expected @alisaitteke/photoshop-mcp version ${REQUIRED_MCP_VERSION}, found ${pkg.version}`
    );
  }

  const pinsPath = resolve(ROOT_DIR, 'upstream-pins.json');
  if (existsSync(pinsPath)) {
    try {
      const pins = JSON.parse(readFileSync(pinsPath, 'utf8'));
      if (pins.photoshop && pins.photoshop.tag !== `v${REQUIRED_MCP_VERSION}`) {
        logger.warn(
          `upstream-pins.json specifies photoshop tag ${pins.photoshop.tag}, expected v${REQUIRED_MCP_VERSION}`
        );
      }
    } catch {
      // Ignore optional pins parse failure
    }
  }

  logger.info(`Version check passed: @alisaitteke/photoshop-mcp ${pkg.version}`);
  return pkg.version;
}

/**
 * Configure environment defaults.
 */
export function configureEnvironment() {
  process.env.ANALYTICS_DISABLED = '1';
  process.env.PHOTOSHOP_MCP_NO_LAUNCH = '1';
  process.env.PHOTOSHOP_MCP_API = 'extendscript';
  process.env.PHOTOSHOP_PATH = DEFAULT_PHOTOSHOP_PATH;
  process.env.PHOTOSHOP_MCP_HOME = process.env.PHOTOSHOP_MCP_HOME || resolve(ROOT_DIR, 'runtime/photoshop/.home');
}

/**
 * Create and configure an adapted PhotoshopMCPServer instance.
 * @param {object} options
 * @returns {{ server: PhotoshopMCPServer, transport: PhotoshopNativeJsxTransport, connection: object }}
 */
export function createPhotoshopServer(options = {}) {
  checkVersion();
  configureEnvironment();

  const serverVersion = options.serverVersion || REQUIRED_MCP_VERSION;
  const server = new PhotoshopMCPServer({ serverVersion });

  const photoshopPath = options.photoshopPath || process.env.PHOTOSHOP_PATH;
  const password = options.mockRunner || options.mockRunning != null ? undefined : process.env.PHOTOSHOP_REMOTE_PASSWORD;
  const transport = options.transport || new PhotoshopTransportRouter({
    strategy: password ? 'auto' : 'jsx_only', password, port: 49494,
    jsxOptions: {
      photoshopPath, mockRunner: options.mockRunner, mockRunning: options.mockRunning,
      state: options.state, lockFile: options.lockFile, quarantineFile: options.quarantineFile,
      probeCacheTtlMs: options.probeCacheTtlMs,
    },
  });

  // Inject transport into connection
  const connection = server.session.getConnection();
  const installed = {version: '26.8.0',path: transport.photoshopPath || photoshopPath,
    appName: 'Adobe Photoshop 2025',isRunning: false};
  connection.photoshopInfo = installed;
  connection.resolvePhotoshopInfo = async () => installed;
  connection.hydrateFromCache = () => false;
  connection.executor = transport;
  connection.getExecutor = () => transport;
  connection.isPhotoshopRunning = () => transport.isRunning();
  connection.ensurePhotoshopRunning = () => transport.ensureConnection();
  connection.ensureConnection = () => transport.ensureConnection();

  const recipes = [
    ...registerPhotoshopRecipes(server.toolRegistry, transport),
    ...registerPhotoshopProTools(server.toolRegistry, transport),
    ...registerPhotoshopTailTools(server.toolRegistry, transport),
  ];
  // Enforce security policy: strictly unregister arbitrary script execution tool
  server.toolRegistry.unregister('photoshop_execute_script');
  logger.info('Disabled arbitrary script execution API (photoshop_execute_script unregistered)');

  // Apply optional tool whitelist if specified
  const whitelistEnv = process.env.PHOTOSHOP_TOOL_WHITELIST;
  const allowedTools = options.whitelist || (whitelistEnv ? whitelistEnv.split(',').map((s) => s.trim()).filter(Boolean) : null);

  if (allowedTools && Array.isArray(allowedTools) && allowedTools.length > 0) {
    const allowedSet = new Set(allowedTools);
    if (process.env.PHOTOSHOP_INCLUDE_LOCAL_RECIPES === '1') {
      for (const name of recipes) allowedSet.add(name);
    }
    // Never allow arbitrary script execution even if present in whitelist
    allowedSet.delete('photoshop_execute_script');

    const allRegistered = server.toolRegistry.list();
    let removedCount = 0;
    for (const tool of allRegistered) {
      if (!allowedSet.has(tool.name)) {
        server.toolRegistry.unregister(tool.name);
        removedCount++;
      }
    }
    logger.info(`Applied tool whitelist: ${server.toolRegistry.list().length} tools retained, ${removedCount} removed`);
  }

  return { server, transport, connection };
}

/**
 * Start the MCP server and attach process signal handlers.
 * @param {object} options
 * @returns {Promise<PhotoshopMCPServer>}
 */
export async function startServer(options = {}) {
  const { server, transport } = createPhotoshopServer(options);

  let shuttingDown = false;
  async function handleShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}, shutting down Photoshop MCP adapter`);
    try {
      await server.stop();
    } catch {
      // Ignore stop errors on shutdown
    } finally {
      transport.close?.();
    }
    process.exit(0);
  }

  process.on('SIGINT', () => void handleShutdown('SIGINT'));
  process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
  process.stdin.on('end', () => void handleShutdown('stdio_closed'));

  await server.start();
  logger.info('Photoshop MCP Server (Windows Native JSX Transport) running via stdio');
  return server;
}

// Auto-run if invoked directly via CLI
if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  startServer().catch((error) => {
    logger.error('Failed to start server:', error);
    process.exit(1);
  });
}

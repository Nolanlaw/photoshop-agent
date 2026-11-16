/**
 * scripts/photoshop-mcp-local.mjs
 *
 * ESM Adapter Launcher for @alisaitteke/photoshop-mcp 1.7.38 on Windows.
 *
 * Guarantees:
 * 1. Fixed version check: strictly validates @alisaitteke/photoshop-mcp pinned version 1.7.38.
 * 2. Reuses official upstream MCP tools and JSON-RPC protocol transparently.
 * 3. Enforces ANALYTICS_DISABLED=1 and PHOTOSHOP_MCP_NO_LAUNCH=1 (preventing automatic Photoshop launch).
 * 4. Injects PhotoshopNativeJsxTransport, maintaining ensureConnection/execute/isRunning semantics.
 * 5. Fixed host path pointing to C:/Program Files/Adobe/Adobe Photoshop 2025/Photoshop.exe.
 * 6. Hard-disables arbitrary script execution API (unregisters photoshop_execute_script).
 * 7. Supports optional tool subset whitelisting (PHOTOSHOP_TOOL_WHITELIST).
 * 8. Zero stdout pollution for clean MCP stdio transport.
 */

import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { PhotoshopMCPServer } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/core/server.js';
import {
  PhotoshopNativeJsxTransport,
  DEFAULT_PHOTOSHOP_PATH,
} from './photoshop-jsx-transport.mjs';
import { Logger } from '../runtime/photoshop/node_modules/@alisaitteke/photoshop-mcp/dist/utils/logger.js';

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

  // Instantiate our native JSX transport
  const transport = options.transport || new PhotoshopNativeJsxTransport({
    photoshopPath: options.photoshopPath || process.env.PHOTOSHOP_PATH,
    mockRunner: options.mockRunner || null,
    mockRunning: options.mockRunning !== undefined ? options.mockRunning : null,
    lockFile: options.lockFile,
    quarantineFile: options.quarantineFile,
  });

  // Inject transport into connection
  const connection = server.session.getConnection();
  const installed = {version: '26.8.0',path: transport.photoshopPath || DEFAULT_PHOTOSHOP_PATH,
    appName: 'Adobe Photoshop 2025',isRunning: false};
  connection.photoshopInfo = installed;
  connection.resolvePhotoshopInfo = async () => installed;
  connection.hydrateFromCache = () => false;
  connection.executor = transport;
  connection.getExecutor = () => transport;
  connection.isPhotoshopRunning = () => transport.isRunning();
  connection.ensurePhotoshopRunning = () => transport.ensureConnection();
  connection.ensureConnection = () => transport.ensureConnection();

  // Limit the stdio bridge to operations verified with the local transport.
  const offline = new Set([
    'photoshop_ping', 'photoshop_get_state', 'photoshop_open_image',
    'photoshop_close_document', 'photoshop_save_document', 'photoshop_get_document_info',
    'photoshop_get_layers', 'photoshop_select_layer_by_name',
    'photoshop_update_text_content', 'photoshop_export_as',
  ]);
  const configured = options.whitelist ?? process.env.PHOTOSHOP_TOOL_WHITELIST?.split(',').map(name => name.trim());
  const allowed = configured ? new Set(configured.filter(name => offline.has(name))) : offline;
  for (const tool of server.toolRegistry.list()) {
    if (!allowed.has(tool.name)) server.toolRegistry.unregister(tool.name);
  }

  return { server, transport, connection };
}

/**
 * Start the MCP server and attach process signal handlers.
 * @param {object} options
 * @returns {Promise<PhotoshopMCPServer>}
 */
export async function startServer(options = {}) {
  const { server } = createPhotoshopServer(options);

  let shuttingDown = false;
  async function handleShutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}, shutting down Photoshop MCP adapter`);
    try {
      await server.stop();
    } catch {
      // Ignore stop errors on shutdown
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

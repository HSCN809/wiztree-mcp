import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fileURLToPath } from 'url';
import * as path from 'path';
import type { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import type { CallToolResult, ServerNotification, ServerRequest } from '@modelcontextprotocol/sdk/types.js';
import { removeOrphanedExports, ScanControl, WizTreeService } from './wiztree.js';
import { handleOverview } from './tools/overview.js';
import { handleDrillDown } from './tools/drill_down.js';
import { handleTopFiles } from './tools/top_files.js';
import { handleExtensionStats } from './tools/extension_stats.js';
import { handleStaleFiles } from './tools/stale_files.js';
import { handleListDrives } from './tools/list_drives.js';
import { installMcp, uninstallMcp } from './installer.js';

declare const __VERSION__: string; // filled in from package.json by tsup.config.ts

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Check CLI arguments for installer commands
const args = process.argv.slice(2);
if (args.includes('install')) {
  // If running from source or dist
  const entryPath = path.resolve(__dirname, 'index.js');
  installMcp(entryPath);
  process.exit(0);
}

if (args.includes('uninstall')) {
  uninstallMcp();
  process.exit(0);
}

// Start MCP Server
const wiztree = new WizTreeService();
const server = new McpServer({
  name: 'wiztree-mcp',
  version: __VERSION__,
});

const limitParam = z.number().int().min(1).max(100).optional();

const filterExcludeParam = z
  .string()
  .optional()
  .describe(
    'Paths to exclude, separated by "|" (e.g. "*.iso|*\\Backup\\*"). Folders that contain excluded items still count them in their size.'
  );

const rescanParam = z
  .boolean()
  .optional()
  .describe(
    'Results may reuse a scan up to 10 minutes old (see scannedAt). Set true to scan again, e.g. after files were deleted.'
  );

const fastScanParam = z
  .boolean()
  .optional()
  .describe(
    'Read the file table of the whole NTFS drive as administrator, which is usually faster but still takes a while on large drives. Windows shows the user an approval prompt. Default false. Only when a whole drive is to be scanned and wiztree_list_drives shows no recent scan of it, ask the user to choose between this and the normal scan, which needs no approval but can take minutes. Never set it without their consent.'
  );

const daysOldParam = z
  .number()
  .int()
  .min(0)
  .max(36500)
  .optional()
  .describe('Days without modification and access after which a file counts as stale (default 90).');

const readOnly = { readOnlyHint: true, openWorldHint: false };

async function runTool(
  name: string,
  options: ScanControl,
  extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
  handler: (control: ScanControl) => Promise<unknown>
): Promise<CallToolResult> {
  const progressToken = extra._meta?.progressToken;
  const startedAt = Date.now();
  const timer =
    progressToken !== undefined &&
    setInterval(() => {
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      extra
        .sendNotification({
          method: 'notifications/progress',
          params: { progressToken, progress: seconds, message: `Scanning, ${seconds}s elapsed` },
        })
        .catch(() => {});
    }, 5000);

  try {
    const res = await handler({ ...options, signal: extra.signal });
    return { content: [{ type: 'text', text: JSON.stringify(res) }] };
  } catch (err: any) {
    return { isError: true, content: [{ type: 'text', text: `Error in ${name}: ${err.message}` }] };
  } finally {
    if (timer) clearInterval(timer);
  }
}

// Tool 1: Overview
server.tool(
  'wiztree_overview',
  'Get high-level disk usage overview: capacity, free space, used space, and largest top-level root folders using WizTree MFT scanner.',
  {
    drive: z
      .string()
      .optional()
      .describe('Drive letter (e.g. "C:" or "D:"). Defaults to "C:".'),
    rescan: rescanParam,
    fastScan: fastScanParam,
  },
  readOnly,
  async ({ drive, rescan, fastScan }, extra) => {
    return runTool('wiztree_overview', { rescan, fastScan }, extra, (control) =>
      handleOverview(wiztree, drive || 'C:', control)
    );
  }
);

// Tool 2: Drill Down
server.tool(
  'wiztree_drill_down',
  'Explore a specific folder level-by-level to investigate what is taking up space inside it, including file/subfolder counts, sizes and how much of each subfolder is stale at any depth below it. To find everything unused, start at the drive and follow the subfolders with the most stale data down.',
  {
    folderPath: z.string().describe('Absolute folder path to inspect (e.g. "C:\\Users\\User\\AppData").'),
    depth: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('Depth levels to list: 1 = direct children (default), 0 = unlimited. Beyond 1, folder sizes include items listed below them, so do not add sizes together.'),
    limit: limitParam.describe('Maximum number of items to return (default 20).'),
    daysOld: daysOldParam,
    rescan: rescanParam,
    fastScan: fastScanParam,
  },
  readOnly,
  async ({ folderPath, depth, limit, daysOld, rescan, fastScan }, extra) => {
    return runTool('wiztree_drill_down', { rescan, fastScan }, extra, (control) =>
      handleDrillDown(wiztree, folderPath, depth ?? 1, limit ?? 20, control, daysOld)
    );
  }
);

// Tool 3: Top Files
server.tool(
  'wiztree_top_files',
  'Find the largest files within a directory or entire drive, sorted by size descending, with optional file pattern filter.',
  {
    targetPath: z.string().describe('Target folder or drive (e.g. "C:\\" or "C:\\Users").'),
    minSizeMb: z
      .number()
      .min(0)
      .optional()
      .describe('Minimum file size in megabytes (default 50 MB).'),
    filter: z
      .string()
      .optional()
      .describe('File pattern filter (e.g. "*.iso|*.vmdk|*.mp4").'),
    filterExclude: filterExcludeParam,
    limit: limitParam.describe('Max files to return (default 25).'),
    rescan: rescanParam,
    fastScan: fastScanParam,
  },
  readOnly,
  async ({ targetPath, minSizeMb, filter, filterExclude, limit, rescan, fastScan }, extra) => {
    return runTool('wiztree_top_files', { rescan, fastScan }, extra, (control) =>
      handleTopFiles(
        wiztree,
        targetPath,
        minSizeMb ?? 50,
        filter,
        filterExclude,
        limit ?? 25,
        control
      )
    );
  }
);

// Tool 4: Extension Stats
server.tool(
  'wiztree_extension_stats',
  'Analyze storage consumption grouped by file extension to discover which file types consume the most space in a given path.',
  {
    targetPath: z.string().describe('Target folder or drive to analyze (e.g. "C:\\Users\\User\\Downloads").'),
    limit: limitParam.describe('Maximum number of extension groups to return (default 15).'),
    rescan: rescanParam,
    fastScan: fastScanParam,
  },
  readOnly,
  async ({ targetPath, limit, rescan, fastScan }, extra) => {
    return runTool('wiztree_extension_stats', { rescan, fastScan }, extra, (control) =>
      handleExtensionStats(wiztree, targetPath, limit ?? 15, control)
    );
  }
);

// Tool 5: Stale Files
server.tool(
  'wiztree_find_stale',
  'Find what has not been used for a long time, for cleanup: checks every file in every subfolder and reports folders whose files are all stale, folders with some stale files, and the largest stale files. Stale means neither modified nor accessed for daysOld days. This is measured from dates only and does not mean that something is safe to delete. Stale files spread over many folders may not make this list, so also follow the stale amounts in wiztree_drill_down. Look into the results, tell the user what each one seems to be, suggest what to check or clean up next, and ask before deleting anything. A normal scan leaves out folders that Windows protects.',
  {
    targetPath: z.string().describe('Drive or folder to search (e.g. "C:\\" or "C:\\Users\\User").'),
    minSizeMb: z
      .number()
      .min(0)
      .optional()
      .describe('Minimum size in MB for the list of single files (default 100 MB). Folders always count files of any size.'),
    daysOld: daysOldParam,
    limit: limitParam.describe('Maximum folders and maximum files to return (default 25 each).'),
    filterExclude: filterExcludeParam,
    rescan: rescanParam,
    fastScan: fastScanParam,
  },
  readOnly,
  async ({ targetPath, minSizeMb, daysOld, limit, filterExclude, rescan, fastScan }, extra) => {
    return runTool('wiztree_find_stale', { rescan, fastScan }, extra, (control) =>
      handleStaleFiles(
        wiztree,
        targetPath,
        minSizeMb ?? 100,
        daysOld ?? 90,
        limit ?? 25,
        filterExclude,
        control
      )
    );
  }
);

// Tool 6: List Drives
server.tool(
  'wiztree_list_drives',
  'List the local drives of this PC with type, file system, capacity and free space, and when each was last scanned in full. Does not scan anything.',
  {},
  readOnly,
  async (_args, extra) => runTool('wiztree_list_drives', {}, extra, ({ signal }) => handleListDrives(wiztree, signal))
);

// Connect via stdio
async function main() {
  removeOrphanedExports();

  const stop = () => wiztree.shutdown().finally(() => process.exit(0));
  process.stdin.once('close', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('[FATAL] WizTree MCP server error:', error);
  process.exit(1);
});

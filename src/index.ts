import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fileURLToPath } from 'url';
import * as path from 'path';
import { WizTreeService } from './wiztree.js';
import { handleOverview } from './tools/overview.js';
import { handleDrillDown } from './tools/drill_down.js';
import { handleTopFiles } from './tools/top_files.js';
import { handleClutterHunt } from './tools/clutter_hunt.js';
import { handleExtensionStats } from './tools/extension_stats.js';
import { handleStaleFiles } from './tools/stale_files.js';
import { installMcp, uninstallMcp } from './installer.js';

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
const exePath = wiztree.getExecutablePath();

if (!exePath) {
  console.error(
    '[ERROR] WizTree executable not found! Please install WizTree or set the WIZTREE_EXE environment variable.'
  );
  process.exit(1);
}

const server = new McpServer({
  name: 'wiztree-mcp',
  version: '1.0.0',
});

// Tool 1: Overview
server.tool(
  'wiztree_overview',
  'Get high-level disk usage overview: capacity, free space, used space, and largest top-level root folders using WizTree MFT scanner.',
  {
    drive: z
      .string()
      .optional()
      .describe('Drive letter or path (e.g. "C:" or "D:"). Defaults to "C:".'),
  },
  async ({ drive }) => {
    try {
      const res = await handleOverview(wiztree, drive || 'C:');
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error in wiztree_overview: ${err.message}` }],
      };
    }
  }
);

// Tool 2: Drill Down
server.tool(
  'wiztree_drill_down',
  'Explore a specific folder level-by-level to investigate what is taking up space inside it, including file/subfolder counts and sizes.',
  {
    folderPath: z.string().describe('Absolute folder path to inspect (e.g. "C:\\Users\\User\\AppData").'),
    depth: z
      .number()
      .optional()
      .describe('Depth levels to inspect (default 1 for direct children).'),
    limit: z
      .number()
      .optional()
      .describe('Maximum number of items to return (default 20).'),
  },
  async ({ folderPath, depth, limit }) => {
    try {
      const res = await handleDrillDown(wiztree, folderPath, depth ?? 1, limit ?? 20);
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error in wiztree_drill_down: ${err.message}` }],
      };
    }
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
      .optional()
      .describe('Minimum file size in megabytes (default 50 MB).'),
    filter: z
      .string()
      .optional()
      .describe('File pattern filter (e.g. "*.iso|*.vmdk|*.mp4").'),
    filterExclude: z
      .string()
      .optional()
      .describe('Patterns to exclude.'),
    limit: z
      .number()
      .optional()
      .describe('Max files to return (default 25).'),
  },
  async ({ targetPath, minSizeMb, filter, filterExclude, limit }) => {
    try {
      const res = await handleTopFiles(
        wiztree,
        targetPath,
        minSizeMb ?? 50,
        filter,
        filterExclude,
        limit ?? 25
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error in wiztree_top_files: ${err.message}` }],
      };
    }
  }
);

// Tool 4: Clutter Hunt (Agentic Storage Cleanup)
server.tool(
  'wiztree_clutter_hunt',
  'Autonomous disk cleanup hunter: searches for rebuildable dependencies (node_modules), dev/package caches (npm, gradle, pip), build outputs (dist, target, build), system temp/crash dumps, and high-file-density cluster hogs. Provides rich metadata (age, category, rebuildable status) for AI confidence scoring.',
  {
    targetPath: z
      .string()
      .optional()
      .describe('Target folder to hunt inside (e.g. "C:\\Users" or "C:\\Projects"). Defaults to "C:\\Users".'),
    minSizeMb: z
      .number()
      .optional()
      .describe('Minimum size threshold in MB for clutter items (default 20 MB).'),
    limit: z
      .number()
      .optional()
      .describe('Maximum candidates to return (default 30).'),
  },
  async ({ targetPath, minSizeMb, limit }) => {
    try {
      const res = await handleClutterHunt(
        wiztree,
        targetPath || process.env.USERPROFILE || 'C:\\Users',
        minSizeMb ?? 20,
        limit ?? 30
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error in wiztree_clutter_hunt: ${err.message}` }],
      };
    }
  }
);

// Tool 5: Extension Stats
server.tool(
  'wiztree_extension_stats',
  'Analyze storage consumption grouped by file extension to discover which file types consume the most space in a given path.',
  {
    targetPath: z.string().describe('Target folder or drive to analyze (e.g. "C:\\Users\\User\\Downloads").'),
    limit: z
      .number()
      .optional()
      .describe('Maximum number of extension groups to return (default 15).'),
  },
  async ({ targetPath, limit }) => {
    try {
      const res = await handleExtensionStats(wiztree, targetPath, limit ?? 15);
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error in wiztree_extension_stats: ${err.message}` }],
      };
    }
  }
);

// Tool 6: Stale Files
server.tool(
  'wiztree_find_stale',
  'Locate large files that have not been modified or accessed for a prolonged period (dormant archives, forgotten ISOs, old installers).',
  {
    targetPath: z.string().describe('Target folder to search inside (e.g. "C:\\Users\\User").'),
    minSizeMb: z
      .number()
      .optional()
      .describe('Minimum size threshold in MB (default 100 MB).'),
    daysOld: z
      .number()
      .optional()
      .describe('Minimum days untouched (default 90 days).'),
    limit: z
      .number()
      .optional()
      .describe('Maximum files to return (default 25).'),
  },
  async ({ targetPath, minSizeMb, daysOld, limit }) => {
    try {
      const res = await handleStaleFiles(
        wiztree,
        targetPath,
        minSizeMb ?? 100,
        daysOld ?? 90,
        limit ?? 25
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
      };
    } catch (err: any) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Error in wiztree_find_stale: ${err.message}` }],
      };
    }
  }
);

// Connect via stdio
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('[FATAL] WizTree MCP server error:', error);
  process.exit(1);
});

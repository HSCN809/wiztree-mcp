import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export interface ClientTarget {
  name: string;
  configPath: string;
  handler: 'mcpServers' | 'claudeCode' | 'openCode' | 'zCode' | 'codexToml' | 'commandCode';
}

export function getClientTargets(): ClientTarget[] {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');

  return [
    {
      name: 'Antigravity',
      configPath: path.join(home, '.gemini', 'config', 'mcp_config.json'),
      handler: 'mcpServers',
    },
    {
      name: 'Cursor',
      configPath: path.join(home, '.cursor', 'mcp.json'),
      handler: 'mcpServers',
    },
    {
      name: 'Claude Desktop',
      configPath: path.join(appData, 'Claude', 'claude_desktop_config.json'),
      handler: 'mcpServers',
    },
    {
      name: 'Claude Code',
      configPath: path.join(home, '.claude.json'),
      handler: 'claudeCode',
    },
    {
      name: 'OpenCode',
      configPath: path.join(home, '.config', 'opencode', 'opencode.json'),
      handler: 'openCode',
    },
    {
      name: 'Codex',
      configPath: path.join(home, '.codex', 'config.toml'),
      handler: 'codexToml',
    },
    {
      name: 'Z Code',
      configPath: path.join(home, '.zcode', 'cli', 'config.json'),
      handler: 'zCode',
    },
    {
      name: 'Command Code',
      configPath: path.join(home, '.commandcode', 'mcp.json'),
      handler: 'commandCode',
    },
  ];
}

function updateTomlCodex(filePath: string, serverEntryPath: string, remove: boolean): boolean {
  if (!fs.existsSync(filePath)) return false;
  const raw = fs.readFileSync(filePath, 'utf-8');
  const lines = raw.split(/\r?\n/);
  const filtered: string[] = [];
  let inWiztreeSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      if (trimmed === '[mcp_servers.wiztree]') {
        inWiztreeSection = true;
        continue;
      } else {
        inWiztreeSection = false;
      }
    }

    if (inWiztreeSection || trimmed.includes('wiztree-mcp')) {
      continue;
    }

    filtered.push(line);
  }

  let content = filtered.join('\n').trimEnd() + '\n';

  if (!remove) {
    const escapedPath = serverEntryPath.replace(/\\/g, '\\\\');
    content += `\n[mcp_servers.wiztree]\ncommand = "node"\nargs = [ "${escapedPath}" ]\n`;
  }

  fs.writeFileSync(filePath, content, 'utf-8');
  return true;
}

export function installMcp(serverEntryPath: string): void {
  console.log('=== WizTree MCP Multi-Client Installer ===');
  console.log(`Server entry point: ${serverEntryPath}\n`);

  const targets = getClientTargets();
  let installedCount = 0;

  for (const target of targets) {
    try {
      const dir = path.dirname(target.configPath);
      const isExisting = fs.existsSync(target.configPath) || fs.existsSync(dir);

      // Handle Codex (TOML)
      if (target.handler === 'codexToml') {
        if (!isExisting) continue;
        updateTomlCodex(target.configPath, serverEntryPath, false);
        console.log(`[OK] Registered to ${target.name}: ${target.configPath}`);
        installedCount++;
        continue;
      }

      // Handle JSON configs
      if (!isExisting && !['Antigravity', 'Cursor', 'Claude Desktop', 'Command Code'].includes(target.name)) {
        continue;
      }

      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      let config: any = {};
      if (fs.existsSync(target.configPath)) {
        try {
          const raw = fs.readFileSync(target.configPath, 'utf-8');
          config = JSON.parse(raw);
        } catch {
          config = {};
        }
      }

      switch (target.handler) {
        case 'mcpServers':
        case 'commandCode':
          if (!config.mcpServers) config.mcpServers = {};
          config.mcpServers.wiztree = {
            command: 'node',
            args: [serverEntryPath],
          };
          break;

        case 'claudeCode':
          if (!config.mcpServers) config.mcpServers = {};
          config.mcpServers.wiztree = {
            type: 'stdio',
            command: 'node',
            args: [serverEntryPath],
          };
          break;

        case 'openCode':
          if (!config.mcp) config.mcp = {};
          config.mcp.wiztree = {
            type: 'local',
            command: ['node', serverEntryPath],
          };
          break;

        case 'zCode':
          if (!config.mcp) config.mcp = {};
          if (!config.mcp.servers) config.mcp.servers = {};
          config.mcp.servers.wiztree = {
            command: 'node',
            args: [serverEntryPath],
          };
          break;
      }

      fs.writeFileSync(target.configPath, JSON.stringify(config, null, 2), 'utf-8');
      console.log(`[OK] Registered to ${target.name}: ${target.configPath}`);
      installedCount++;
    } catch (err: any) {
      console.error(`[FAIL] Could not register to ${target.name}: ${err.message}`);
    }
  }

  console.log(`\nSuccessfully registered WizTree MCP to ${installedCount} AI clients!`);
}

export function uninstallMcp(): void {
  console.log('=== WizTree MCP Multi-Client Uninstaller ===\n');
  const targets = getClientTargets();
  let removedCount = 0;

  for (const target of targets) {
    if (!fs.existsSync(target.configPath)) continue;

    try {
      if (target.handler === 'codexToml') {
        updateTomlCodex(target.configPath, '', true);
        console.log(`[OK] Removed from ${target.name}: ${target.configPath}`);
        removedCount++;
        continue;
      }

      const raw = fs.readFileSync(target.configPath, 'utf-8');
      const config = JSON.parse(raw);
      let modified = false;

      if ((target.handler === 'mcpServers' || target.handler === 'claudeCode' || target.handler === 'commandCode') && config.mcpServers?.wiztree) {
        delete config.mcpServers.wiztree;
        modified = true;
      } else if (target.handler === 'openCode' && config.mcp?.wiztree) {
        delete config.mcp.wiztree;
        modified = true;
      } else if (target.handler === 'zCode' && config.mcp?.servers?.wiztree) {
        delete config.mcp.servers.wiztree;
        modified = true;
      }

      if (modified) {
        fs.writeFileSync(target.configPath, JSON.stringify(config, null, 2), 'utf-8');
        console.log(`[OK] Removed from ${target.name}: ${target.configPath}`);
        removedCount++;
      }
    } catch (err: any) {
      console.error(`[FAIL] Could not remove from ${target.name}: ${err.message}`);
    }
  }

  console.log(`\nWizTree MCP successfully uninstalled from ${removedCount} clients.`);
}

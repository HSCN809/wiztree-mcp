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

function readConfig(filePath: string): string {
  // Windows editors may save a BOM, which JSON.parse rejects.
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '') : '';
}

function parseJsonConfig(filePath: string): any {
  const raw = readConfig(filePath);
  if (!raw.trim()) return {};

  let config: any;
  try {
    config = JSON.parse(raw);
  } catch {
    // The parser message quotes file content, which may include secrets.
    throw new Error(`${filePath} is not valid JSON. File left unchanged.`);
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(`${filePath} is not a JSON object. File left unchanged.`);
  }
  return config;
}

function writeConfig(filePath: string, content: string): void {
  if (fs.existsSync(filePath)) {
    if (fs.readFileSync(filePath, 'utf-8') === content) return;
    fs.copyFileSync(filePath, `${filePath}.bak`);
  }
  fs.writeFileSync(filePath, content, 'utf-8');
}

function isInstalled(target: ClientTarget): boolean {
  if (fs.existsSync(target.configPath)) return true;
  // Claude Code keeps its config directly in the home folder, which always exists.
  const dir = target.handler === 'claudeCode' ? path.join(os.homedir(), '.claude') : path.dirname(target.configPath);
  return fs.existsSync(dir);
}

/** The command that AI clients use to start the server. */
function launchCommand(serverEntryPath: string): [string, ...string[]] {
  // npx runs from the npm cache, where the file is gone once the cache is cleaned.
  // npx itself is a .cmd file, which some clients can only start through cmd.
  return serverEntryPath.split(/[\\/]/).includes('_npx')
    ? ['cmd', '/c', 'npx', '-y', 'wiztree-mcp']
    : ['node', serverEntryPath];
}

function updateTomlCodex(filePath: string, [command, ...args]: string[], remove: boolean): boolean {
  const raw = readConfig(filePath);
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const kept: string[] = [];
  let inWiztreeSection = false;
  let found = false;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      inWiztreeSection = /^\[\s*mcp_servers\s*\.\s*(["']?)wiztree\1\s*[.\]]/.test(trimmed);
      found ||= inWiztreeSection;
    }

    // Comments are kept: they may describe the section that follows.
    if (inWiztreeSection && !trimmed.startsWith('#')) continue;

    kept.push(line);
  }

  if (remove && !found) return false;

  let content = kept.join(eol).trimEnd();
  if (content) content += eol;

  if (!remove) {
    if (content) content += eol;
    content += ['[mcp_servers.wiztree]', `command = "${command}"`, `args = [ ${args.map((arg) => JSON.stringify(arg)).join(', ')} ]`, ''].join(eol);
  }

  writeConfig(filePath, content);
  return true;
}

export function installMcp(serverEntryPath: string): void {
  console.log('=== WizTree MCP Multi-Client Installer ===');
  const launch = launchCommand(serverEntryPath);
  const [command, ...args] = launch;
  console.log(`Server command: ${launch.join(' ')}\n`);

  const targets = getClientTargets();
  let installedCount = 0;

  for (const target of targets) {
    try {
      if (!isInstalled(target)) {
        console.log(`[SKIP] ${target.name} not found`);
        continue;
      }

      // Handle Codex (TOML)
      if (target.handler === 'codexToml') {
        updateTomlCodex(target.configPath, launch, false);
        console.log(`[OK] Registered to ${target.name}: ${target.configPath}`);
        installedCount++;
        continue;
      }

      // Handle JSON configs
      const config = parseJsonConfig(target.configPath);

      switch (target.handler) {
        case 'mcpServers':
        case 'commandCode':
          if (!config.mcpServers) config.mcpServers = {};
          config.mcpServers.wiztree = {
            command,
            args,
          };
          break;

        case 'claudeCode':
          if (!config.mcpServers) config.mcpServers = {};
          config.mcpServers.wiztree = {
            type: 'stdio',
            command,
            args,
          };
          break;

        case 'openCode':
          if (!config.mcp) config.mcp = {};
          config.mcp.wiztree = {
            type: 'local',
            command: launch,
          };
          break;

        case 'zCode':
          if (!config.mcp) config.mcp = {};
          if (!config.mcp.servers) config.mcp.servers = {};
          config.mcp.servers.wiztree = {
            command,
            args,
          };
          break;
      }

      writeConfig(target.configPath, JSON.stringify(config, null, 2));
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
        if (!updateTomlCodex(target.configPath, [], true)) continue;
        console.log(`[OK] Removed from ${target.name}: ${target.configPath}`);
        removedCount++;
        continue;
      }

      const config = parseJsonConfig(target.configPath);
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
        writeConfig(target.configPath, JSON.stringify(config, null, 2));
        console.log(`[OK] Removed from ${target.name}: ${target.configPath}`);
        removedCount++;
      }
    } catch (err: any) {
      console.error(`[FAIL] Could not remove from ${target.name}: ${err.message}`);
    }
  }

  console.log(`\nWizTree MCP successfully uninstalled from ${removedCount} clients.`);
}

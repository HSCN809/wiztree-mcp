import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getClientTargets, installMcp, uninstallMcp } from '../node_modules/.cache/test/installer.js';

const SERVER = 'C:\\tools\\wiztree-mcp\\dist\\index.js';
const ENV_KEYS = ['USERPROFILE', 'HOME', 'APPDATA'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
let home;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'wiztree-installer-'));
  process.env.USERPROFILE = home;
  process.env.HOME = home;
  process.env.APPDATA = path.join(home, 'AppData', 'Roaming');
  // Guards the real configs of whoever runs the tests.
  for (const target of getClientTargets()) assert.ok(target.configPath.startsWith(home));
  mock.method(console, 'log', () => {});
  mock.method(console, 'error', () => {});
});

afterEach(() => {
  mock.restoreAll();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  fs.rmSync(home, { recursive: true, force: true });
});

function write(relative, content) {
  const file = path.join(home, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}
const read = (file) => fs.readFileSync(file, 'utf-8');
const printed = (method) => method.mock.calls.map((call) => call.arguments[0]).join('\n');

test('invalid JSON is left untouched and other clients still register', () => {
  const broken = '{ "secret": "abc", // comment\n "mcpServers": {} }';
  const cursor = write('.cursor/mcp.json', broken);
  const claude = write('.claude.json', '{}');
  installMcp(SERVER);
  assert.equal(read(cursor), broken);
  assert.ok(!fs.existsSync(`${cursor}.bak`));
  assert.match(printed(console.error), /\[FAIL\].*Cursor/);
  assert.doesNotMatch(printed(console.error), /abc/);
  assert.deepEqual(JSON.parse(read(claude)).mcpServers.wiztree.args, [SERVER]);
});

test('an install through npx does not point into the npm cache', () => {
  const claude = write('.claude.json', '{}');
  const openCode = write('.config/opencode/opencode.json', '{}');
  const zCode = write('.zcode/cli/config.json', '{}');
  const codex = write('.codex/config.toml', '');
  installMcp('C:\\Users\\a\\AppData\\Local\\npm-cache\\_npx\\1f2e\\node_modules\\wiztree-mcp\\dist\\index.js');
  const args = ['/c', 'npx', '-y', 'wiztree-mcp'];
  assert.deepEqual(JSON.parse(read(claude)).mcpServers.wiztree, { type: 'stdio', command: 'cmd', args });
  assert.deepEqual(JSON.parse(read(openCode)).mcp.wiztree.command, ['cmd', ...args]);
  assert.deepEqual(JSON.parse(read(zCode)).mcp.servers.wiztree, { command: 'cmd', args });
  assert.equal(read(codex), '[mcp_servers.wiztree]\ncommand = "cmd"\nargs = [ "/c", "npx", "-y", "wiztree-mcp" ]\n');
});

test('JSON that is not an object is left untouched', () => {
  const cursor = write('.cursor/mcp.json', '[]');
  installMcp(SERVER);
  assert.equal(read(cursor), '[]');
  assert.match(printed(console.error), /\[FAIL\].*Cursor/);
});

test('JSON with a BOM keeps its settings', () => {
  const claude = write('.claude.json', '\uFEFF{"theme":"dark","mcpServers":{"other":{"command":"x"}}}');
  installMcp(SERVER);
  const config = JSON.parse(read(claude));
  assert.equal(config.theme, 'dark');
  assert.deepEqual(config.mcpServers.other, { command: 'x' });
  assert.ok(config.mcpServers.wiztree);
});

test('an empty JSON file is treated as an empty config', () => {
  const cursor = write('.cursor/mcp.json', '');
  installMcp(SERVER);
  assert.ok(JSON.parse(read(cursor)).mcpServers.wiztree);
});

test('one backup holds the state before the last change', () => {
  const original = '{"theme":"dark"}';
  const claude = write('.claude.json', original);
  installMcp(SERVER);
  assert.equal(read(`${claude}.bak`), original);
  installMcp(SERVER);
  assert.equal(read(`${claude}.bak`), original, 'an unchanged config must not replace the backup');
  const installed = read(claude);
  uninstallMcp();
  assert.equal(read(`${claude}.bak`), installed);
  assert.deepEqual(JSON.parse(read(claude)), { theme: 'dark', mcpServers: {} });
});

test('only installed clients are written to', () => {
  installMcp(SERVER);
  assert.deepEqual(fs.readdirSync(home), []);

  fs.mkdirSync(path.join(home, '.claude'));
  fs.mkdirSync(path.join(home, '.codex'));
  installMcp(SERVER);
  assert.deepEqual(fs.readdirSync(home).sort(), ['.claude', '.claude.json', '.codex']);
  assert.match(read(path.join(home, '.codex', 'config.toml')), /^\[mcp_servers\.wiztree\]\n/);
});

const OTHER_TOML = [
  'model = "x"',
  '',
  '[projects."c:/dev/wiztree-mcp"]',
  'trust_level = "trusted"',
  '',
  '[mcp_servers.files]',
  'args = [ "c:/dev/wiztree-mcp" ]',
].join('\r\n');

test('Codex: only WizTree sections are replaced', () => {
  const codex = write(
    '.codex/config.toml',
    [
      '[mcp_servers.wiztree] # old',
      'command = "old"',
      '[mcp_servers.wiztree.env]',
      'A = "1"',
      '[mcp_servers."wiztree"]',
      'command = "older"',
      '# my settings',
      '[mcp_servers.wiztree2]',
      'command = "keep"',
      OTHER_TOML,
      '',
    ].join('\r\n'),
  );
  installMcp(SERVER);
  const rest = `# my settings\r\n[mcp_servers.wiztree2]\r\ncommand = "keep"\r\n${OTHER_TOML}\r\n`;
  const expected = `${rest}\r\n[mcp_servers.wiztree]\r\ncommand = "node"\r\nargs = [ "${SERVER.replaceAll('\\', '\\\\')}" ]\r\n`;
  assert.equal(read(codex), expected);
  const backup = read(`${codex}.bak`);
  installMcp(SERVER);
  assert.equal(read(codex), expected);
  assert.equal(read(`${codex}.bak`), backup);
  uninstallMcp();
  assert.equal(read(codex), rest);
});

test('Codex: uninstall without a WizTree section changes nothing', () => {
  const codex = write('.codex/config.toml', OTHER_TOML);
  uninstallMcp();
  assert.equal(read(codex), OTHER_TOML);
  assert.ok(!fs.existsSync(`${codex}.bak`));
  assert.doesNotMatch(printed(console.log), /\[OK\]/);
});

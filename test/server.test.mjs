import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('the server starts without WizTree and validates its input', async (t) => {
  const nowhere = path.join(os.tmpdir(), 'no-wiztree-here');
  // Windows restores ProgramFiles for every new process, so the server process overrides it itself.
  const fakeEnv = { WIZTREE_EXE: '', ProgramFiles: nowhere, 'ProgramFiles(x86)': nowhere, LOCALAPPDATA: nowhere };
  const override = `data:text/javascript,Object.assign(process.env,${encodeURIComponent(JSON.stringify(fakeEnv))})`;
  const client = new Client({ name: 'test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', override, 'node_modules/.cache/test/index.js'],
    })
  );

  assert.equal(client.getServerVersion().version, JSON.parse(fs.readFileSync('package.json', 'utf-8')).version);

  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true, tool.name);

  const call = async (name, args) => {
    const res = await client.callTool({ name, arguments: args }).catch((err) => ({ isError: true, content: [{ text: err.message }] }));
    assert.equal(res.isError, true);
    return res.content[0].text;
  };
  const drives = JSON.parse((await client.callTool({ name: 'wiztree_list_drives' })).content[0].text).drives;
  const system = drives.find((d) => d.drive === process.env.SystemDrive);
  assert.ok(system.capacityBytes > system.freeSpaceBytes && system.freeSpaceBytes > 0);
  assert.equal(system.recentScanAt, null);

  const folderPath = os.tmpdir();
  assert.match(await call('wiztree_drill_down', { folderPath }), /WizTree is not installed/);
  for (const bad of [{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { depth: -1 }]) {
    assert.match(await call('wiztree_drill_down', { folderPath, ...bad }), /validation|invalid/i, JSON.stringify(bad));
  }
  assert.match(await call('wiztree_find_stale', { targetPath: folderPath, daysOld: -1 }), /validation|invalid/i);
});

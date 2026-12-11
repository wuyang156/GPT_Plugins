import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { HOME } from '../src/config.js';

const client = new Client({ name: 'bridge-stdio-smoke', version: '1.0.0' });
try {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(HOME, 'src', 'stdio.js')], stderr: 'pipe' }));
  const list = await client.listTools();
  assert.equal(list.tools.length, 13);
  const status = await client.callTool({ name: 'get_status', arguments: {} });
  assert.equal(status.isError, undefined);
  assert.equal(status.structuredContent.shellIsSandboxed, false);
  const files = await client.callTool({ name: 'list_directory', arguments: { path: '.' } });
  assert.equal(files.isError, undefined);
  console.log(JSON.stringify({ transport: 'stdio → authenticated HTTP', tools: list.tools.length, mode: status.structuredContent.mode, listDirectory: 'passed' }, null, 2));
} finally { await client.close(); }

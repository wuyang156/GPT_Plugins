import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mcpCommand } from '../scripts/configure-tunnel.mjs';

test('MCP command preserves Windows paths and spaces for the tunnel parser', () => {
  assert.equal(mcpCommand('D:\\Node js\\node.exe', 'D:\\My Project\\stdio.js'),
    '"D:/Node js/node.exe" "D:/My Project/stdio.js"');
});

const client = fileURLToPath(new URL('../.local/tools/tunnel-client-v0.0.22/tunnel-client.exe', import.meta.url));
test('installed tunnel client accepts paths with spaces in its real preflight', {
  skip: process.platform !== 'win32' || !fs.existsSync(client),
}, () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge tunnel test '));
  try {
    const node = path.join(fixture, 'node executable.exe');
    const adapter = path.join(fixture, 'stdio adapter.js');
    fs.copyFileSync(process.execPath, node);
    fs.writeFileSync(adapter, '');
    const result = spawnSync(client, [
      'init', '--sample', 'sample_mcp_stdio_local', '--profile', 'path-test',
      '--profile-dir', path.join(fixture, 'profiles'),
      '--tunnel-id', `tunnel_${'0'.repeat(32)}`,
      '--mcp-command', mcpCommand(node, adapter),
    ], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.ok(fs.existsSync(path.join(fixture, 'profiles', 'path-test.yaml')));
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

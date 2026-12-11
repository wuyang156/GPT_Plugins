import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startServer } from '../src/server.js';
import { fixture } from './helpers.js';

async function setup(t, overrides = {}) {
  const f = fixture(t, overrides);
  const secrets = { adminToken: randomBytes(32).toString('hex'), mcpToken: randomBytes(32).toString('hex'), port: 0 };
  const server = await startServer({ engine: f.engine, secrets });
  t.after(() => server.close());
  return { ...f, server, secrets, url: `http://127.0.0.1:${server.port}` };
}

test('admin API requires independent token and blocks foreign origins/hosts', async t => {
  const { url, secrets } = await setup(t);
  assert.equal((await fetch(`${url}/api/state`)).status, 401);
  assert.equal((await fetch(`${url}/api/state`, { headers: { 'X-Bridge-Admin': secrets.mcpToken } })).status, 401);
  assert.equal((await fetch(`${url}/api/state`, { headers: { 'X-Bridge-Admin': secrets.adminToken, Origin: 'https://evil.example' } })).status, 403);
  const foreignHostStatus = await new Promise((resolve, reject) => {
    http.get(`${url}/health`, { headers: { Host: 'evil.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
  });
  assert.equal(foreignHostStatus, 403);
  assert.equal((await fetch(`${url}/api/state`, { headers: { 'X-Bridge-Admin': secrets.adminToken } })).status, 200);
  assert.equal((await fetch(`${url}/mcp`, { method: 'POST' })).status, 401);
  const page = await fetch(url);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.doesNotMatch(await page.text(), new RegExp(secrets.adminToken));
});

test('real MCP SDK client discovers tools and performs approval-bound write/read/edit', async t => {
  const { url, secrets } = await setup(t, { mode: 'review' });
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secrets.mcpToken}` } } }));
  t.after(() => client.close());
  const { tools } = await client.listTools();
  assert.equal(tools.length, 13);
  assert.equal(tools.find(tool => tool.name === 'write_file').annotations.readOnlyHint, false);
  assert.equal(tools.find(tool => tool.name === 'get_status').annotations.readOnlyHint, true);
  assert.equal(tools.some(tool => /policy|approve$/.test(tool.name)), false);
  const status = await client.callTool({ name: 'get_status', arguments: {} });
  assert.equal(status.structuredContent.mode, 'review');
  assert.equal(JSON.stringify(status).includes(secrets.adminToken), false);
  const request = await client.callTool({ name: 'write_file', arguments: { path: 'mcp.txt', content: 'MCP 中文成功', expectedSha256: null, reason: 'integration test' } });
  const approvalId = request.structuredContent.approvalId;
  assert.ok(approvalId);
  const premature = await client.callTool({ name: 'execute_approved_action', arguments: { approvalId } });
  assert.equal(premature.isError, true);
  const approved = await fetch(`${url}/api/approvals/${approvalId}`, { method: 'POST', headers: { 'X-Bridge-Admin': secrets.adminToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ approved: true }) });
  assert.equal(approved.status, 200);
  const written = await client.callTool({ name: 'execute_approved_action', arguments: { approvalId } });
  assert.equal(written.isError, undefined);
  const read = await client.callTool({ name: 'read_file', arguments: { path: 'mcp.txt' } });
  assert.equal(read.structuredContent.content, 'MCP 中文成功');
  const editRequest = await client.callTool({ name: 'edit_file', arguments: { path: 'mcp.txt', oldText: '成功', newText: '通过', expectedSha256: read.structuredContent.sha256, reason: 'edit test' } });
  assert.equal(editRequest.structuredContent.status, 'approval_required');
});

test('MCP schema rejects invalid arguments and cannot change permissions', async t => {
  const { url, secrets } = await setup(t);
  const client = new Client({ name: 'validation-test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${secrets.mcpToken}` } } }));
  t.after(() => client.close());
  const invalid = await client.callTool({ name: 'read_file', arguments: { path: '.', maxLines: -1 } });
  assert.equal(invalid.isError, true);
  const denied = await client.callTool({ name: 'write_file', arguments: { path: 'test.txt', content: 'test', expectedSha256: null, reason: 'test' } });
  assert.equal(denied.isError, true);
  const unknown = await client.callTool({ name: 'set_policy', arguments: { mode: 'full_access' } });
  assert.equal(unknown.isError, true);
});

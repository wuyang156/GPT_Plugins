import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, writeArgs, waitJob } from './helpers.js';

test('read-only permits UTF-8 reads but denies writes and commands', async t => {
  const { engine, root } = fixture(t);
  fs.writeFileSync(path.join(root, '中文.txt'), '第一行\r\n第二行');
  const result = await engine.call('read_file', { path: '中文.txt', startLine: 2, maxLines: 1 });
  assert.equal(result.content, '第二行');
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  await assert.rejects(engine.call('write_file', writeArgs()), /Read-only/);
  await assert.rejects(engine.call('run_command', { command: 'echo test', cwd: '.', reason: 'test' }), /Read-only/);
});

test('blocks traversal, sibling prefixes, internal state and junction escapes', async t => {
  const { engine, root, outside, data } = fixture(t);
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(data, 'secret.txt'), 'internal');
  await assert.rejects(engine.call('read_file', { path: '../outside/secret.txt' }), /outside/);
  await assert.rejects(engine.call('read_file', { path: path.join(data, 'secret.txt') }), /protected/);
  fs.symlinkSync(outside, path.join(root, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(engine.call('read_file', { path: 'escape/secret.txt' }), /outside/);
  await engine.setPolicy({ ...engine.policy, mode: 'workspace' });
  await assert.rejects(engine.call('write_file', writeArgs('escape/new.txt')), /outside/);
  assert.equal(fs.existsSync(path.join(outside, 'new.txt')), false);
});

test('blocks hard links even when their local pathname is allowed', async t => {
  const { engine, root, outside } = fixture(t);
  fs.writeFileSync(path.join(outside, 'linked.txt'), 'secret');
  fs.linkSync(path.join(outside, 'linked.txt'), path.join(root, 'alias.txt'));
  await assert.rejects(engine.call('read_file', { path: 'alias.txt' }), /Hard-linked/);
});

test('blocks Windows device paths, ADS and ambiguous path components', { skip: process.platform !== 'win32' }, async t => {
  const { engine } = fixture(t);
  for (const file of ['NUL', 'CON.txt', 'hello.txt:secret', '\\\\localhost\\c$\\file', '\\\\?\\C:\\Windows', 'a.\\file', 'C:relative', '\\Windows', 'a \\file', 'LPT1.txt']) {
    await assert.rejects(engine.call('read_file', { path: file }));
  }
});

test('review mode queues exact operations, deduplicates retries and consumes approval once', async t => {
  const { engine, root } = fixture(t, { mode: 'review' });
  const request = await engine.call('write_file', writeArgs());
  assert.equal(request.status, 'approval_required');
  assert.equal(fs.existsSync(path.join(root, 'hello.txt')), false);
  assert.equal((await engine.call('write_file', writeArgs())).approvalId, request.approvalId);
  await assert.rejects(engine.call('execute_approved_action', { approvalId: request.approvalId }), /pending/);
  engine.decide(request.approvalId, true);
  await engine.call('execute_approved_action', { approvalId: request.approvalId });
  assert.equal(fs.readFileSync(path.join(root, 'hello.txt'), 'utf8'), writeArgs().content);
  await assert.rejects(engine.call('execute_approved_action', { approvalId: request.approvalId }), /consumed/);
});

test('denied, expired and invalidated approvals cannot execute', async t => {
  const { engine } = fixture(t, { mode: 'review' });
  const denied = await engine.call('write_file', writeArgs('denied.txt'));
  engine.decide(denied.approvalId, false);
  await assert.rejects(engine.call('execute_approved_action', { approvalId: denied.approvalId }), /denied/);
  const expired = await engine.call('write_file', writeArgs('expired.txt'));
  engine.approval(expired.approvalId).expiresAt = Date.now() - 1;
  assert.equal((await engine.call('get_approval', { approvalId: expired.approvalId })).status, 'expired');
  assert.throws(() => engine.decide(expired.approvalId, true), /no longer pending/);
  const stale = await engine.call('write_file', writeArgs('stale.txt'));
  engine.decide(stale.approvalId, true);
  await engine.setPolicy({ ...engine.policy, mode: 'workspace' });
  await assert.rejects(engine.call('execute_approved_action', { approvalId: stale.approvalId }), /invalidated/);
});

test('rechecks target and file hash when executing an approval', async t => {
  const { engine, root } = fixture(t, { mode: 'review' });
  fs.writeFileSync(path.join(root, 'file.txt'), 'original');
  const original = await engine.call('read_file', { path: 'file.txt' });
  const approval = await engine.call('write_file', { ...writeArgs('file.txt'), expectedSha256: original.sha256 });
  engine.decide(approval.approvalId, true);
  fs.writeFileSync(path.join(root, 'file.txt'), 'human edit');
  await assert.rejects(engine.call('execute_approved_action', { approvalId: approval.approvalId }), /Conflict/);
  assert.equal(fs.readFileSync(path.join(root, 'file.txt'), 'utf8'), 'human edit');
});

test('approved missing target cannot be redirected through a new junction inside allowed roots', async t => {
  const { engine, root, outside } = fixture(t, { mode: 'review' });
  await engine.setPolicy({ ...engine.policy, roots: [root, outside] });
  const request = await engine.call('write_file', writeArgs('newdir/file.txt'));
  engine.decide(request.approvalId, true);
  fs.symlinkSync(outside, path.join(root, 'newdir'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(engine.call('execute_approved_action', { approvalId: request.approvalId }), /target changed/);
  assert.equal(fs.existsSync(path.join(outside, 'file.txt')), false);
});

test('conflict-safe edits preserve BOM and CRLF and back up previous contents', async t => {
  const { engine, root, data } = fixture(t, { mode: 'workspace' });
  const original = '\uFEFF你好\r\nworld\r\n';
  const created = await engine.call('write_file', writeArgs('file.txt', original));
  const edited = await engine.call('edit_file', { path: 'file.txt', oldText: 'world', newText: '世界', expectedSha256: created.sha256, reason: 'translate' });
  assert.equal(fs.readFileSync(path.join(root, 'file.txt'), 'utf8'), '\uFEFF你好\r\n世界\r\n');
  assert.equal(fs.readFileSync(path.join(data, 'backups', edited.backupId), 'utf8'), original);
  await assert.rejects(engine.call('write_file', writeArgs('file.txt')), /already exists/);
  await assert.rejects(engine.call('delete_file', { path: 'file.txt', expectedSha256: created.sha256, reason: 'test' }), /Conflict/);
  const deleted = await engine.call('delete_file', { path: 'file.txt', expectedSha256: edited.sha256, reason: 'test' });
  assert.ok(deleted.backupId);
  assert.equal(fs.existsSync(path.join(root, 'file.txt')), false);
});

test('exact replacement rejects ambiguous matches and oversized output', async t => {
  const { engine } = fixture(t, { mode: 'workspace', maxFileBytes: 1024 });
  const file = await engine.call('write_file', writeArgs('file.txt', 'one one'));
  await assert.rejects(engine.call('edit_file', { path: 'file.txt', oldText: 'one', newText: 'two', expectedSha256: file.sha256, reason: 'test' }), /exactly once/);
  await assert.rejects(engine.call('write_file', writeArgs('big.txt', 'x'.repeat(1025))), /maxFileBytes/);
});

test('literal search handles Chinese, bounds results and skips external links', async t => {
  const { engine, root, outside } = fixture(t);
  fs.writeFileSync(path.join(root, 'a.txt'), '中文关键词\n关键词\n关键词');
  fs.writeFileSync(path.join(outside, 'secret.txt'), '关键词');
  fs.symlinkSync(outside, path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = await engine.call('search_files', { path: '.', query: '关键词', maxResults: 2 });
  assert.equal(result.results.length, 2);
  assert.ok(result.results.every(r => r.path === fs.realpathSync.native(path.join(root, 'a.txt'))));
  assert.equal(result.truncated, true);
});

test('full access requires local acknowledgement and command access remains separately disabled', async t => {
  const { engine, outside } = fixture(t);
  const full = { ...engine.policy, mode: 'full_access' };
  await assert.rejects(engine.setPolicy(full), /Confirm/);
  await engine.setPolicy(full, true);
  fs.writeFileSync(path.join(outside, 'file.txt'), 'allowed');
  assert.equal((await engine.call('read_file', { path: path.join(outside, 'file.txt') })).content, 'allowed');
  await assert.rejects(engine.call('run_command', { command: 'echo test', cwd: '.', reason: 'test' }), /disabled/);
});

test('pause blocks filesystem and job output while status remains accessible', async t => {
  const { engine } = fixture(t, { mode: 'workspace' });
  await engine.pause();
  assert.equal((await engine.call('get_status', {})).paused, true);
  await assert.rejects(engine.call('list_directory', { path: '.' }), /paused/);
  await assert.rejects(engine.call('write_file', writeArgs()), /paused/);
});

test('command approval, UTF-8 output, exit status and environment filtering', async t => {
  const { engine } = fixture(t, { mode: 'workspace', commandsEnabled: true });
  process.env.BRIDGE_TEST_SECRET = 'never-inherit-this';
  t.after(() => { delete process.env.BRIDGE_TEST_SECRET; });
  const command = process.platform === 'win32' ? 'Write-Output "中文命令成功"; Write-Output $env:BRIDGE_TEST_SECRET' : 'printf "中文命令成功\\n%s" "$BRIDGE_TEST_SECRET"';
  const approval = await engine.call('run_command', { command, cwd: '.', reason: 'test' });
  assert.equal(approval.status, 'approval_required');
  assert.equal(engine.jobs.list().length, 0);
  engine.decide(approval.approvalId, true);
  const job = await engine.call('execute_approved_action', { approvalId: approval.approvalId });
  const completed = await waitJob(engine, job.id);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.exitCode, 0);
  assert.match(completed.output, /中文命令成功/);
  assert.doesNotMatch(completed.output, /never-inherit/);
});

test('command timeout stops a live process', async t => {
  const { engine } = fixture(t, { mode: 'full_access', commandsEnabled: true, commandTimeoutSeconds: 1 });
  const command = process.platform === 'win32' ? 'Start-Sleep -Seconds 30' : 'sleep 30';
  const job = await engine.call('run_command', { command, cwd: '.', reason: 'test', timeoutSeconds: 10 });
  const finished = await waitJob(engine, job.id);
  assert.equal(finished.status, 'timed_out');
});

test('permission change cancels running commands and output is capped', async t => {
  const { engine } = fixture(t, { mode: 'full_access', commandsEnabled: true, maxOutputBytes: 1024 });
  const verbose = process.platform === 'win32' ? 'Write-Output ("x" * 5000)' : 'printf "%5000s" x';
  const first = await engine.call('run_command', { command: verbose, cwd: '.', reason: 'test' });
  const output = await waitJob(engine, first.id);
  assert.equal(output.truncated, true);
  assert.ok(Buffer.byteLength(output.output) <= 1024);
  const second = await engine.call('run_command', { command: process.platform === 'win32' ? 'Start-Sleep -Seconds 30' : 'sleep 30', cwd: '.', reason: 'test' });
  await engine.setPolicy({ ...engine.policy, mode: 'read_only', commandsEnabled: false });
  assert.equal((await waitJob(engine, second.id)).status, 'cancelled');
});

test('audit does not store write content', async t => {
  const { engine, data } = fixture(t, { mode: 'workspace' });
  await engine.call('write_file', writeArgs('secret.txt', 'PRIVATE_CONTENT_MARKER'));
  assert.doesNotMatch(fs.readFileSync(path.join(data, 'audit.jsonl'), 'utf8'), /PRIVATE_CONTENT_MARKER/);
});

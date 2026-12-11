import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Engine } from '../src/engine.js';
import { defaultPolicy } from '../src/config.js';

export function fixture(t, overrides = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'local-bridge-test-'));
  const root = path.join(temp, 'work'), data = path.join(temp, 'data'), outside = path.join(temp, 'outside');
  for (const directory of [root, data, outside]) fs.mkdirSync(directory);
  const engine = new Engine({ policy: { ...defaultPolicy(root), ...overrides }, dataDir: data });
  t.after(async () => { await engine.jobs.stopAll(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { temp, root, data, outside, engine };
}
export const writeArgs = (file = 'hello.txt', content = '你好\r\nworld\r\n') => ({ path: file, content, expectedSha256: null, reason: 'test write' });
export async function waitJob(engine, id, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const job = engine.jobs.get(id);
    if (job.status !== 'running') return job;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  throw new Error('Job did not finish');
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

export const HOME = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DATA = path.join(HOME, '.local');
export const DEFAULT_WORKSPACE = path.join(HOME, 'workspace');
export const policySchema = z.object({
  mode: z.enum(['read_only', 'review', 'workspace', 'full_access']),
  roots: z.array(z.string().min(1)).min(1).max(30),
  commandsEnabled: z.boolean(),
  paused: z.boolean(),
  maxFileBytes: z.number().int().min(1024).max(4 * 1024 * 1024),
  commandTimeoutSeconds: z.number().int().min(1).max(3600),
  maxOutputBytes: z.number().int().min(1024).max(4 * 1024 * 1024),
}).strict();

export const defaultPolicy = (root = DEFAULT_WORKSPACE) => ({
  mode: 'read_only', roots: [root], commandsEnabled: false, paused: false,
  maxFileBytes: 1024 * 1024, commandTimeoutSeconds: 120, maxOutputBytes: 256 * 1024,
});

export function saveJson(file, value) {
  const tmp = `${file}.${randomBytes(8).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  try { fs.renameSync(tmp, file); } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}

export function initialize() {
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  fs.mkdirSync(DEFAULT_WORKSPACE, { recursive: true });
  const secretsFile = path.join(DATA, 'secrets.json');
  if (!fs.existsSync(secretsFile)) saveJson(secretsFile, {
    adminToken: randomBytes(32).toString('hex'),
    mcpToken: randomBytes(32).toString('hex'), port: 38461,
  });
  const policyFile = path.join(DATA, 'policy.json');
  if (!fs.existsSync(policyFile)) saveJson(policyFile, defaultPolicy());
  return {
    secrets: JSON.parse(fs.readFileSync(secretsFile, 'utf8')),
    policy: policySchema.parse(JSON.parse(fs.readFileSync(policyFile, 'utf8'))),
    policyFile,
  };
}

export function readSecrets() {
  return JSON.parse(fs.readFileSync(path.join(DATA, 'secrets.json'), 'utf8'));
}

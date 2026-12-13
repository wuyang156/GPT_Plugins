import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mcpCommand } from './configure-tunnel.mjs';

const client = process.argv[2];
const configDir = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'tunnel-client');
const config = fs.readFileSync(path.join(configDir, 'chatgpt-local-bridge.yaml'), 'utf8');
const tunnelId = config.match(/\btunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}\b/)?.[0];
if (!client || !tunnelId) throw new Error('Configure the tunnel first.');
const result = spawnSync(client, [
  'runtimes', 'connect', '--alias', 'chat2work', '--profile', 'chat2work-managed',
  '--tunnel-id', tunnelId, '--runtime-api-key', 'env:CONTROL_PLANE_API_KEY',
  '--mcp-command', mcpCommand(process.execPath, fileURLToPath(new URL('../src/stdio.js', import.meta.url))),
], { stdio: 'inherit', windowsHide: true });
if (result.error) console.error('Could not launch the managed tunnel.');
process.exitCode = result.status ?? 1;

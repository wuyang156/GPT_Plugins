import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { initialize, HOME, DATA, DEFAULT_WORKSPACE } from './config.js';
import { Engine } from './engine.js';
import { startServer } from './server.js';

function openPanel(secrets) {
  const url = `http://127.0.0.1:${secrets.port}/#${secrets.adminToken}`;
  if (process.platform === 'win32') {
    const script = `Start-Process '${url}'`;
    spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: 'ignore' }).unref();
  } else {
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' }).unref();
  }
}

const action = process.argv[2] || 'start';
try {
  if (!['setup', 'start', 'panel'].includes(action)) throw new Error('Usage: node src/cli.js [setup|start|panel] [--open]');
  const { secrets, policy, policyFile } = initialize();
  if (action === 'setup') {
    fs.writeFileSync(path.join(DATA, 'mcp-client.json'), JSON.stringify({ mcpServers: {
      'local-computer': { command: process.execPath, args: [path.join(HOME, 'src', 'stdio.js')] },
    } }, null, 2));
    console.log(`Setup complete. Workspace: ${DEFAULT_WORKSPACE}\nStart: npm start\nControl panel: npm run panel\nMCP client configuration: .local/mcp-client.json`);
  } else if (action === 'panel') {
    const response = await fetch(`http://127.0.0.1:${secrets.port}/health`, { signal: AbortSignal.timeout(2000) });
    if (!response.ok || (await response.json()).name !== 'chatgpt-local-bridge') throw new Error('Start the service first with npm start');
    openPanel(secrets);
    console.log('Opened local control panel.');
  } else {
    try {
      const existing = await fetch(`http://127.0.0.1:${secrets.port}/health`, { signal: AbortSignal.timeout(1000) });
      if (existing.ok && (await existing.json()).name === 'chatgpt-local-bridge') {
        if (process.argv.includes('--open')) openPanel(secrets);
        console.log('Local Bridge is already running. Use panel.cmd to open its control panel.');
        process.exit(0);
      }
    } catch { /* Nothing is listening yet. */ }
    const engine = new Engine({ policy, policyFile, dataDir: DATA, protectedTree: HOME, workspaceException: DEFAULT_WORKSPACE });
    const server = await startServer({ engine, secrets });
    console.log(`Local Bridge is listening on 127.0.0.1:${server.port}. Mode: ${policy.mode}.\nRun npm run panel to open the authenticated control panel. Ctrl+C stops the service.`);
    if (process.argv.includes('--open')) openPanel(secrets);
    let stopping = false;
    const stop = async () => { if (stopping) return; stopping = true; await server.close(); process.exit(0); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  }
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? 'Port 38461 is already in use. If Local Bridge is running, use npm run panel.' : error.message);
  process.exitCode = 1;
}

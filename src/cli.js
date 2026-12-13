import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { initialize, HOME, DATA, DEFAULT_WORKSPACE } from './config.js';
import { Engine } from './engine.js';
import { startServer } from './server.js';

async function openPanel(secrets) {
  const url = `http://127.0.0.1:${secrets.port}/#${secrets.adminToken}`;
  let child;
  if (process.platform === 'win32') {
    const script = `Start-Process '${url}'`;
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: 'ignore' });
  } else {
    child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' });
  }
  await new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error('Could not open the browser. Try panel.cmd again.')));
    child.once('close', code => code === 0 ? resolve() : reject(new Error('Browser launcher failed. Try panel.cmd again.')));
  });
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
    await openPanel(secrets);
    console.log('Opened local control panel.');
  } else {
    let alreadyRunning = false;
    try {
      const existing = await fetch(`http://127.0.0.1:${secrets.port}/health`, { signal: AbortSignal.timeout(1000) });
      if (existing.ok && (await existing.json()).name === 'chatgpt-local-bridge') {
        alreadyRunning = true;
      }
    } catch { /* Nothing is listening yet. */ }
    if (alreadyRunning) {
      console.log('Local Bridge is already running. The existing service will keep running.');
      if (process.argv.includes('--open')) {
        await openPanel(secrets);
        console.log('Opened local control panel.');
      }
      process.exit(0);
    }
    const engine = new Engine({ policy, policyFile, dataDir: DATA, protectedTree: HOME, workspaceException: DEFAULT_WORKSPACE });
    const server = await startServer({ engine, secrets });
    console.log(`Local Bridge is listening on 127.0.0.1:${server.port}. Mode: ${policy.mode}.\nRun npm run panel to open the authenticated control panel. Ctrl+C stops the service.`);
    let stopping = false;
    const stop = async () => { if (stopping) return; stopping = true; await server.close(); process.exit(0); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    if (process.argv.includes('--open')) {
      try { await openPanel(secrets); }
      catch (error) { console.error(error.message); }
    }
  }
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? 'Port 38461 is already in use. If Local Bridge is running, use npm run panel.' : error.message);
  process.exitCode = 1;
}

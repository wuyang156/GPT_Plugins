import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The tunnel client parses this as a shell-style command on Windows too.
// Forward slashes avoid backslash escapes; spawnSync preserves embedded quotes
// that Windows PowerShell 5.1 would otherwise strip from native arguments.
export function mcpCommand(nodePath, adapterPath) {
  return [nodePath, adapterPath].map(value => {
    const portable = value.replaceAll('\\', '/');
    return `"${portable.replaceAll('"', '\\"')}"`;
  }).join(' ');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [client, tunnelId] = process.argv.slice(2);
  if (!client || !/^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$/.test(tunnelId || '')) {
    console.error('Expected tunnel-client path and a valid tunnel ID.');
    process.exitCode = 1;
  } else {
    const adapter = fileURLToPath(new URL('../src/stdio.js', import.meta.url));
    const result = spawnSync(client, [
      'init', '--sample', 'sample_mcp_stdio_local',
      '--profile', 'chatgpt-local-bridge', '--tunnel-id', tunnelId,
      '--mcp-command', mcpCommand(process.execPath, adapter),
    ], { stdio: 'inherit', windowsHide: true });
    if (result.error) console.error(`Could not start tunnel-client: ${result.error.message}`);
    process.exitCode = result.status ?? 1;
  }
}

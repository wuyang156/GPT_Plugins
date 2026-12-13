// One-shot loopback-only form: keep the runtime key out of chat and command args.
import http from 'node:http';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('Windows DPAPI is required.');
const keyFile = fileURLToPath(new URL('../.local/tunnel-key.dpapi', import.meta.url));
const csrf = crypto.randomBytes(32).toString('hex');
let saved = false;
let origin;
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) {
    res.writeHead(403).end('Forbidden'); return;
  }
  if (req.method === 'GET' && req.url === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>保存隧道密钥</title>' +
      '<h1>保存隧道运行密钥</h1><p>仅保存到本机，使用 Windows 当前用户加密。</p>' +
      `<form method="post" action="/save"><input type="hidden" name="csrf" value="${csrf}">` +
      '<label>运行密钥 <input type="password" name="key" autocomplete="off" required></label>' +
      '<button type="submit">加密保存</button></form></html>'); return;
  }
  if (req.method !== 'POST' || req.url !== '/save') { res.writeHead(404).end(); return; }
  if (req.headers.origin !== origin || saved) { res.writeHead(403).end('Forbidden'); return; }
  let body = '';
  try {
    for await (const chunk of req) {
      body += chunk.toString('utf8');
      if (body.length > 16384) { res.writeHead(413).end('Too large'); return; }
    }
    const form = new URLSearchParams(body);
    const key = (form.get('key') || '').trim();
    if (form.get('csrf') !== csrf || !/^sk-[A-Za-z0-9_-]{20,}$/.test(key)) {
      res.writeHead(400).end('Invalid key or request'); return;
    }
    const script = "$ErrorActionPreference='Stop'; $value=[Console]::In.ReadToEnd(); " +
      "$secure=ConvertTo-SecureString $value -AsPlainText -Force; " +
      "$encrypted=ConvertFrom-SecureString $secure; " +
      "[IO.File]::WriteAllText($env:BRIDGE_TUNNEL_KEY_FILE,$encrypted); $value=$null; $secure.Dispose()";
    const childEnv = { ...process.env, BRIDGE_TUNNEL_KEY_FILE: keyFile };
    // PowerShell 7 module paths break Windows PowerShell 5.1 autoloading.
    delete childEnv.PSModulePath;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      input: key, encoding: 'utf8', windowsHide: true, timeout: 15000,
      env: childEnv,
    });
    if (result.status !== 0) throw new Error('Encryption failed');
    saved = true;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><meta charset="utf-8"><title>密钥已保存</title><h1>密钥已加密保存</h1><p>可以关闭此页面，继续连接隧道。</p>');
    console.log('Runtime key encrypted with Windows DPAPI.');
    server.close();
    clearTimeout(expiry);
  } catch {
    res.writeHead(500).end('Could not encrypt the key. No key was logged.');
  }
});
const expiry = setTimeout(() => { server.close(); server.closeAllConnections(); }, 10 * 60 * 1000);
server.listen(0, '127.0.0.1', () => {
  origin = `http://127.0.0.1:${server.address().port}`;
  console.log(`Key setup form: ${origin}/`);
});

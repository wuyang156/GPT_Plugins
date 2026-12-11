import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';

// Deliberately do not inherit API keys, bridge credentials, or arbitrary parent env vars.
function commandEnvironment() {
  const allowed = new Set(['systemroot', 'windir', 'comspec', 'path', 'pathext', 'temp', 'tmp', 'userprofile', 'home', 'appdata', 'localappdata', 'programfiles', 'programfiles(x86)', 'programdata', 'homedrive', 'homepath', 'lang', 'lc_all']);
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
}

export class Jobs {
  constructor(audit = () => {}) { this.jobs = new Map(); this.audit = audit; }
  start({ command, cwd, timeoutSeconds, maxOutputBytes }) {
    if ([...this.jobs.values()].filter(j => j.status === 'running').length >= 4) throw new Error('Maximum 4 simultaneous jobs');
    if (this.jobs.size >= 100) {
      const oldest = [...this.jobs.values()].find(j => j.status !== 'running');
      if (oldest) this.jobs.delete(oldest.id);
    }
    const id = randomUUID();
    const windows = process.platform === 'win32';
    const executable = windows ? `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` : '/bin/sh';
    const script = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding;\n${command}`;
    const args = windows ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')] : ['-c', command];
    const child = spawn(executable, args, { cwd, env: commandEnvironment(), windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] });
    const job = { id, command, cwd, status: 'running', startedAt: new Date().toISOString(), output: '', outputBytes: 0, truncated: false, child, exitCode: null, stopRequested: null };
    this.jobs.set(id, job);
    const append = value => {
      const bytes = Buffer.from(value);
      const remaining = maxOutputBytes - job.outputBytes;
      if (bytes.length > remaining) job.truncated = true;
      if (remaining <= 0) return;
      let part = bytes.subarray(0, remaining).toString('utf8');
      if (part.endsWith('\uFFFD')) part = part.slice(0, -1);
      job.output += part;
      job.outputBytes += Buffer.byteLength(part);
    };
    for (const stream of [child.stdout, child.stderr]) {
      const decoder = new StringDecoder('utf8');
      stream.on('data', chunk => append(decoder.write(chunk)));
      stream.on('end', () => append(decoder.end()));
    }
    child.on('error', error => { job.error = error.message; });
    child.on('close', (code, signal) => {
      clearTimeout(job.timer);
      job.exitCode = code;
      job.signal = signal;
      job.status = job.error ? 'failed' : (job.stopRequested || (code === 0 ? 'completed' : 'failed'));
      job.finishedAt = new Date().toISOString();
      delete job.child;
      this.audit('job_finished', { id, status: job.status, exitCode: code });
    });
    job.timer = setTimeout(() => { this.stop(id, 'timed_out').catch(error => { job.error = error.message; }); }, timeoutSeconds * 1000);
    job.timer.unref();
    return this.get(id);
  }
  get(id) {
    const job = this.jobs.get(id);
    if (!job) throw new Error('Unknown job; jobs do not survive a service restart');
    const { child, timer, outputBytes, ...publicJob } = job;
    return publicJob;
  }
  list() { return [...this.jobs.keys()].reverse().map(id => this.get(id)); }
  async stop(id, reason = 'cancelled') {
    const job = this.jobs.get(id);
    if (!job) throw new Error('Unknown job');
    if (job.status !== 'running') return this.get(id);
    job.stopRequested = reason;
    if (job.child?.pid) {
      if (process.platform === 'win32') {
        await new Promise((resolve, reject) => {
          const killer = spawn(`${process.env.SystemRoot || 'C:\\Windows'}\\System32\\taskkill.exe`, ['/PID', String(job.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          killer.on('error', reject);
          killer.on('close', code => {
            if (code !== 0 && job.status === 'running') reject(new Error('Unable to stop process tree; inspect Task Manager'));
            else resolve();
          });
        });
      } else {
        try { process.kill(-job.child.pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
    }
    return this.get(id);
  }
  async stopAll() {
    const results = await Promise.allSettled([...this.jobs.keys()].map(id => this.stop(id)));
    return results.filter(r => r.status === 'rejected').map(r => r.reason.message);
  }
}

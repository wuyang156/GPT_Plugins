const $ = id => document.getElementById(id);
const labels = { read_only: '只读', review: '逐次审批', workspace: '工作区自动编辑', full_access: '完全访问' };
const descriptions = { read_only: '文件仅可读取；写入和命令均被拒绝。', review: '读取允许目录；每次文件变更和命令需在此审批。', workspace: '允许目录内的文件变更自动执行；命令仍需逐次审批。', full_access: '文件工具可访问本机所有目录（桥接器内部文件除外）。启用命令后，命令无需本机逐次审批。' };
const incoming = location.hash.slice(1);
if (/^[a-f0-9]{64}$/.test(incoming)) sessionStorage.setItem('bridge-admin', incoming);
history.replaceState(null, '', '/');
const token = sessionStorage.getItem('bridge-admin') || '';
let hydrated = false;
let dirty = false;
let approvalSignature = '';
let jobsSignature = '';
function notice(message, error = false) { $('notice').textContent = message; $('notice').className = error ? 'error' : ''; }
async function api(endpoint, data) {
  const response = await fetch(`/api${endpoint}`, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'X-Bridge-Admin': token, ...(data === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || '请求失败');
  return body;
}
function element(tag, text, className) { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el; }
function empty(container, text) { container.replaceChildren(element('div', text, 'empty')); }
function button(text, action, className) {
  const el = element('button', text, className);
  el.addEventListener('click', async () => {
    el.disabled = true;
    try { await action(); await refresh(); } catch (e) { notice(e.message, true); } finally { el.disabled = false; }
  });
  return el;
}
function fillPolicy(policy) {
  $('mode').value = policy.mode;
  $('roots').value = policy.roots.join('\n');
  $('commands').checked = policy.commandsEnabled;
  $('paused').checked = policy.paused;
  $('timeout').value = policy.commandTimeoutSeconds;
  $('file-limit').value = policy.maxFileBytes / 1024;
  $('output-limit').value = policy.maxOutputBytes / 1024;
  $('mode-description').textContent = descriptions[policy.mode];
}
function renderApprovals(records) {
  const signature = JSON.stringify(records);
  if (signature === approvalSignature) return;
  approvalSignature = signature;
  const container = $('approvals'); container.replaceChildren();
  const active = records.filter(r => ['pending', 'approved'].includes(r.status));
  if (!active.length) return empty(container, '没有等待审批的操作。');
  for (const record of active) {
    const card = element('div', undefined, 'request');
    card.append(element('strong', record.name), element('span', record.status === 'approved' ? '已批准，等待 GPT 执行' : '待批准', 'tag'));
    card.append(element('p', record.args.reason || '', 'muted'));
    card.append(element('pre', JSON.stringify(record.args, null, 2)));
    card.append(element('p', `有效期至 ${new Date(record.expiresAt).toLocaleTimeString()} · ${record.id}`, 'hint'));
    if (record.status === 'pending') card.append(
      button('批准这一次', async () => { await api(`/approvals/${record.id}`, { approved: true }); notice('已批准。回到 ChatGPT，让它继续执行已批准的操作。'); }),
      button('拒绝', async () => { await api(`/approvals/${record.id}`, { approved: false }); notice('已拒绝。'); }, 'secondary'),
    );
    container.append(card);
  }
}
function renderJobs(jobs) {
  const signature = JSON.stringify(jobs);
  if (signature === jobsSignature) return;
  jobsSignature = signature;
  const container = $('jobs');
  const openIds = new Set([...container.querySelectorAll('details[open]')].map(el => el.dataset.id));
  container.replaceChildren();
  if (!jobs.length) return empty(container, '暂无命令任务。');
  for (const job of jobs) {
    const card = element('div', undefined, 'job');
    card.append(element('strong', job.cwd), element('span', job.status, 'tag'));
    card.append(element('pre', job.command));
    const details = element('details'); details.dataset.id = job.id; details.open = openIds.has(job.id);
    details.append(element('summary', `查看输出${job.truncated ? '（已截断）' : ''} · exit ${job.exitCode ?? '—'}`), element('pre', job.output || job.error || '暂无输出'));
    card.append(details);
    if (job.status === 'running') card.append(button('停止任务', () => api(`/jobs/${job.id}/stop`, {}), 'danger'));
    container.append(card);
  }
}
async function refresh() {
  const state = await api('/state');
  if (!hydrated || !dirty) fillPolicy(state.status);
  if (!hydrated) notice('已连接。权限设置与审批仅在这台电脑上生效。');
  hydrated = true;
  $('mode-label').textContent = state.status.paused ? '已暂停' : labels[state.status.mode];
  $('pending-count').textContent = state.approvals.filter(r => r.status === 'pending').length;
  $('running-count').textContent = state.jobs.filter(r => r.status === 'running').length;
  renderApprovals(state.approvals); renderJobs(state.jobs);
  $('audit').replaceChildren(...state.audit.slice(0, 60).map(row => element('div', `${new Date(row.time).toLocaleString()}  ${row.event}  ${row.tool || row.mode || row.id || ''}${row.error ? ` · ${row.error}` : ''}`, 'audit-row')));
}
$('policy-form').addEventListener('input', () => { dirty = true; });
$('mode').addEventListener('change', () => { $('mode-description').textContent = descriptions[$('mode').value]; });
$('policy-form').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter; submit.disabled = true;
  try {
    const result = await api('/policy', { policy: {
      mode: $('mode').value, roots: $('roots').value.split('\n').map(s => s.trim()).filter(Boolean),
      commandsEnabled: $('commands').checked, paused: $('paused').checked,
      commandTimeoutSeconds: Number($('timeout').value), maxFileBytes: Number($('file-limit').value) * 1024, maxOutputBytes: Number($('output-limit').value) * 1024,
    }, acknowledgeHostAccess: $('ack').checked });
    dirty = false; $('ack').checked = false;
    notice(result.stopErrors.length ? `权限已保存，但有进程未能停止：${result.stopErrors.join('；')}` : '权限已保存。旧审批已失效，运行中的任务已请求停止。', result.stopErrors.length > 0);
    await refresh();
  } catch (e) { notice(e.message, true); } finally { submit.disabled = false; }
});
$('pause').addEventListener('click', async () => {
  try { const result = await api('/pause', {}); dirty = false; await refresh(); notice(result.stopErrors.length ? `已暂停；部分进程未能停止：${result.stopErrors.join('；')}` : '已暂停所有文件操作，并请求停止运行中的命令。', result.stopErrors.length > 0); }
  catch (e) { notice(e.message, true); }
});
async function poll() {
  try { await refresh(); } catch (e) { notice(`连接失败：${e.message}。请保持服务运行，使用 panel.cmd 重新打开面板。`, true); }
  setTimeout(poll, 2500);
}
if (token) poll(); else notice('此页面需要本机管理凭据。请在项目目录运行 panel.cmd 或 npm run panel。', true);

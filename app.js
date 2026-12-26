(() => {
'use strict';
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = s => String(s).replace(/[^a-z0-9]+/gi, '_');
const SECTIONS = window.SECTIONS, B = window.BACKEND;
const ALL = SECTIONS.flatMap(s => s.fields);
const TITLE = ALL.find(f => f.title) || ALL[0];
const CHOICE = f => ['select', 'radio', 'chips'].includes(f.type);
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const fmtDate = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const show = v => Array.isArray(v) ? v.join(', ') : (v ?? '');
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};

/* ---------- backend ---------- */
async function rpc(fn, args) {
  const r = await fetch(`${B.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: B.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {})
  });
  const txt = await r.text();
  let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!r.ok) { const e = new Error((j && j.message) || 'Request failed'); e.server = true; throw e; }
  return j;
}

let me = store.get('lb_session', null); // {code,name,role,id}
let rows = [], mine = [], editing = null, current = null, delArm = false, pollT = null;

/* ---------- gate ---------- */
function showOnly(id) { for (const g of ['gateLogin', 'gateSetup', 'app']) $(g).classList.toggle('hide', g !== id); }
async function boot() {
  if (me) { startApp(); return; }
  try { const need = await rpc('setup_needed'); showOnly(need ? 'gateSetup' : 'gateLogin'); }
  catch (e) { showOnly('gateLogin'); $('loginMsg').textContent = 'No connection — check your signal and reload.'; }
}
$('fLogin').addEventListener('submit', async e => {
  e.preventDefault(); const code = $('loginCode').value.trim();
  if (!code) { $('loginMsg').textContent = 'Enter your code.'; return; }
  $('loginMsg').textContent = 'Checking…';
  try { const u = await rpc('login', { p_code: code }); me = { code, ...u }; store.set('lb_session', me); $('loginCode').value = ''; $('loginMsg').textContent = ''; startApp(); }
  catch (err) { $('loginMsg').textContent = err.server ? 'That code is not valid.' : 'No connection — try again.'; }
});
$('fSetup').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('setupName').value.trim(), c1 = $('setupCode').value, c2 = $('setupCode2').value;
  if (c1.length < 6) { $('setupMsg').textContent = 'Use at least 6 characters.'; return; }
  if (c1 !== c2) { $('setupMsg').textContent = 'The two codes do not match.'; return; }
  try { await rpc('claim_admin', { p_name: name, p_code: c1 }); const u = await rpc('login', { p_code: c1 }); me = { code: c1, ...u }; store.set('lb_session', me); startApp(); }
  catch (err) { $('setupMsg').textContent = err.message; }
});
$('signOut').addEventListener('click', () => { store.del('lb_session'); me = null; clearInterval(pollT); location.hash = ''; location.reload(); });

/* ---------- views ---------- */
const VIEWS = () => me.role === 'admin'
  ? [['results', 'Live results'], ['visit', 'New visit'], ['team', 'Team']]
  : [['visit', 'New visit'], ['mine', 'My visits']];
function route() {
  if (!me) return;
  const vs = VIEWS(); let v = location.hash.slice(1);
  if (!vs.some(x => x[0] === v)) v = vs[0][0];
  for (const s of ['visit', 'mine', 'results', 'team']) $('v-' + s).classList.toggle('hide', s !== v);
  $('nav').querySelectorAll('a').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'team') loadTeam();
  if (v === 'mine') loadMine();
}
addEventListener('hashchange', route);
function startApp() {
  showOnly('app');
  $('whoName').textContent = me.name + (me.role === 'admin' ? ' · admin' : '');
  $('nav').innerHTML = VIEWS().map(([k, l]) => `<a href="#${k}" data-v="${k}">${esc(l)}</a>`).join('');
  route();
  flushOutbox();
  if (me.role === 'admin') { loadResults(); clearInterval(pollT); pollT = setInterval(() => { if (!document.hidden) loadResults(); }, 10000); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && me?.role === 'admin') loadResults(); });
}
function authFail(err) { if (err?.server && /Wrong code|Not allowed/.test(err.message)) { store.del('lb_session'); alertGone(); } }
function alertGone() { me = null; clearInterval(pollT); showOnly('gateLogin'); $('loginMsg').textContent = 'Your code is no longer active. Ask the admin for a new one.'; }
const setDot = (c) => { $('dot').className = 'dot ' + c; };

/* ---------- form ---------- */
function fieldHTML(f) {
  const req = f.required ? ' <span class="req">*</span>' : '';
  const wide = f.full || f.type === 'chips' || f.type === 'radio' || f.type === 'textarea';
  const cls = 'fld' + (wide ? ' full' : '');
  if (f.type === 'chips' || f.type === 'radio') {
    const t = f.type === 'chips' ? 'checkbox' : 'radio';
    return `<div class="${cls}" id="grp_${f.id}" tabindex="-1">${esc(f.label)}${req}<div class="chips">${(f.options || []).map(o => `<input type="${t}" name="${f.id}" id="${f.id}_${slug(o)}" value="${esc(o)}"><label for="${f.id}_${slug(o)}">${esc(o)}</label>`).join('')}</div></div>`;
  }
  let input;
  if (f.type === 'select') input = `<select id="${f.id}"><option value="">—</option>${(f.options || []).map(o => `<option>${esc(o)}</option>`).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${f.id}"></textarea>`;
  else {
    const im = { number: ' inputmode="decimal" step="any"', tel: ' inputmode="tel"', email: ' inputmode="email"', url: ' inputmode="url"' }[f.type] || '';
    input = `<input id="${f.id}" type="${f.type || 'text'}"${im}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}>`;
  }
  return `<label class="${cls}">${esc(f.label)}${req}${input}</label>`;
}
$('sections').innerHTML = SECTIONS.map(s => `<fieldset><legend>${esc(s.title)}</legend><div class="grid">${s.fields.map(fieldHTML).join('')}</div></fieldset>`).join('');

function readForm() {
  const o = {};
  for (const f of ALL) {
    if (f.type === 'chips') o[f.id] = [...document.querySelectorAll(`input[name="${f.id}"]:checked`)].map(e => e.value);
    else if (f.type === 'radio') o[f.id] = document.querySelector(`input[name="${f.id}"]:checked`)?.value || '';
    else { const v = $(f.id).value.trim(); o[f.id] = f.type === 'number' ? (v === '' ? null : Number(v)) : v; }
  }
  return o;
}
function fillForm(o) {
  for (const f of ALL) {
    if (f.type === 'chips' || f.type === 'radio') document.querySelectorAll(`input[name="${f.id}"]`).forEach(e => e.checked = f.type === 'radio' ? o[f.id] === e.value : (o[f.id] || []).includes(e.value));
    else $(f.id).value = o[f.id] ?? '';
  }
}
function resetForm() { $('f').reset(); editing = null; $('editBanner').classList.add('hide'); $('save').textContent = 'Save visit'; store.del('lb_draft'); }
const msg = (t, c) => { $('msg').textContent = t; $('msg').className = 'msg ' + (c || ''); };

// keep an unsent draft on the phone
$('f').addEventListener('input', () => store.set('lb_draft', { editing, data: readForm() }));
const draft = store.get('lb_draft', null);
if (draft?.data) { fillForm(draft.data); if (draft.editing) { editing = draft.editing; $('editBanner').classList.remove('hide'); $('save').textContent = 'Update visit'; } }

/* outbox: visits saved while offline are sent when the signal is back */
const outbox = () => store.get('lb_outbox', []);
function showOutbox() { const n = outbox().length; $('outboxNote').classList.toggle('hide', !n); $('outboxNote').textContent = `${n} visit${n === 1 ? '' : 's'} waiting to send — will send automatically when you have signal.`; }
let flushing = false;
async function flushOutbox() {
  if (flushing || !me) return; flushing = true;
  let q = outbox();
  while (q.length) {
    const it = q[0];
    try { await rpc('save_visit', { p_code: me.code, p_id: it.id, p_data: it.data }); q.shift(); store.set('lb_outbox', q); setDot('on'); }
    catch (err) { if (err.server) { authFail(err); if (!me) break; q.shift(); store.set('lb_outbox', q); } else { setDot('bad'); break; } }
  }
  flushing = false; showOutbox();
  if (me?.role === 'admin') loadResults(); else if (!$('v-mine').classList.contains('hide')) loadMine();
}
addEventListener('online', flushOutbox);
setInterval(() => { if (outbox().length) flushOutbox(); }, 20000);

$('f').addEventListener('submit', async e => {
  e.preventDefault();
  const o = readForm();
  for (const f of ALL) {
    const v = o[f.id], empty = v == null || v === '' || (Array.isArray(v) && !v.length);
    if (f.required && empty) { msg(`Fill in “${f.label}”.`, 'err'); ($(f.id) || $('grp_' + f.id))?.focus(); return; }
    if (f.type === 'url' && v && !/^https:\/\//i.test(v)) { msg(`“${f.label}” should start with https://`, 'err'); $(f.id).focus(); return; }
  }
  const id = editing || uuid();
  const btn = $('save'); btn.disabled = true; msg('Saving…');
  try {
    await rpc('save_visit', { p_code: me.code, p_id: id, p_data: o });
    resetForm(); msg('Saved ✓ ' + show(o[TITLE.id]), 'ok'); setDot('on');
    if (me.role === 'admin') loadResults();
  } catch (err) {
    if (err.server) { msg('Not saved: ' + err.message, 'err'); authFail(err); }
    else { const q = outbox().filter(x => x.id !== id); q.push({ id, data: o }); store.set('lb_outbox', q); resetForm(); showOutbox(); setDot('bad'); msg('No signal — kept on this phone, will send automatically.', 'ok'); }
  }
  btn.disabled = false; scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => { if (/ok/.test($('msg').className)) msg(''); }, 6000);
});
$('clear').addEventListener('click', () => { resetForm(); msg(''); });

/* ---------- rep: my visits ---------- */
const LOGF = [TITLE, ...ALL.filter(f => f.log && f !== TITLE)];
$('mineHead').innerHTML = `<tr><th>Date</th>${LOGF.map(f => `<th>${esc(f.label)}</th>`).join('')}</tr>`;
async function loadMine() {
  try { mine = await rpc('my_visits', { p_code: me.code }) || []; setDot('on'); }
  catch (err) { authFail(err); setDot('bad'); return; }
  $('mine').innerHTML = mine.map(r => `<tr data-id="${esc(r.id)}"><td>${esc(fmtDate(r.created_at))}</td>${LOGF.map((f, i) => `<td>${i ? '' : '<b>'}${esc(show(r.data?.[f.id]))}${i ? '' : '</b>'}</td>`).join('')}</tr>`).join('');
  $('mineEmpty').style.display = mine.length ? 'none' : 'block';
}
$('mine').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) showDetail(tr.dataset.id, mine); });

/* ---------- admin: results ---------- */
async function loadResults() {
  if (me?.role !== 'admin') return;
  try { rows = await rpc('list_visits', { p_code: me.code }) || []; setDot('on'); render(); }
  catch (err) { authFail(err); setDot('bad'); }
}
function filtered() {
  const p = $('fPeriod').value, rep = $('fRep').value, q = $('q').value.trim().toLowerCase();
  let cut = 0; if (p !== 'all') { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - Number(p)); cut = d.getTime(); }
  return rows.filter(r => new Date(r.created_at).getTime() >= cut && (!rep || r.rep_id === rep) && (!q || ALL.map(f => show(r.data?.[f.id])).join(' ').toLowerCase().includes(q)));
}
function bars(el, entries) {
  entries = entries.filter(e => e[1]);
  if (!entries.length) { el.innerHTML = '<p class="empty">No data yet</p>'; return; }
  const max = Math.max(...entries.map(e => e[1]));
  el.innerHTML = entries.map(([k, n]) => `<div class="row"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${n / max * 100}%"></div></div><b>${n}</b></div>`).join('');
}
function tally(list, f) {
  const c = {}; for (const r of list) { const v = r.data?.[f.id]; for (const x of (Array.isArray(v) ? v : [v])) if (x) c[x] = (c[x] || 0) + 1; }
  const order = f.options ? f.options.filter(o => c[o]).concat(Object.keys(c).filter(k => !f.options.includes(k))) : Object.keys(c).sort((a, b) => c[b] - c[a]);
  return order.map(k => [k, c[k]]);
}
const AUTO = ALL.filter(f => f.chart);
$('auto').innerHTML = AUTO.map(f => `<div class="panel"><h3>${esc(f.label)}</h3><div id="ch_${f.id}"></div></div>`).join('');
$('auto').style.display = AUTO.length ? '' : 'none';
$('logHead').innerHTML = `<tr><th>Date</th>${LOGF.map(f => `<th>${esc(f.label)}</th>`).join('')}<th>Rep</th></tr>`;

function render() {
  const reps = [...new Map(rows.filter(r => r.rep_id).map(r => [r.rep_id, r.rep || 'Someone'])).entries()];
  const fr = $('fRep'), sel = fr.value;
  fr.innerHTML = '<option value="">All reps</option>' + reps.map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('');
  fr.value = reps.some(r => r[0] === sel) ? sel : '';
  const f = filtered(), d0 = new Date(); d0.setHours(0, 0, 0, 0); const w0 = new Date(d0); w0.setDate(w0.getDate() - 7);
  const ts = r => new Date(r.created_at).getTime();
  $('kVisits').textContent = f.length;
  $('kToday').textContent = f.filter(r => ts(r) >= d0.getTime()).length;
  $('kWeek').textContent = f.filter(r => ts(r) >= w0.getTime()).length;
  $('headline').textContent = f.length ? `${f.length} visit${f.length === 1 ? '' : 's'}` : 'Live results';

  const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(d0); d.setDate(d.getDate() - i); days.push(d); }
  const dc = {}; for (const r of f) { const k = ymd(new Date(r.created_at)); dc[k] = (dc[k] || 0) + 1; }
  const dEnt = days.map(d => [d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }), dc[ymd(d)] || 0]);
  if (dEnt.some(e => e[1])) { const max = Math.max(...dEnt.map(e => e[1])); $('cDays').innerHTML = dEnt.map(([k, n]) => `<div class="row"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${n / max * 100}%"></div></div><b>${n}</b></div>`).join(''); }
  else $('cDays').innerHTML = '<p class="empty">No data yet</p>';
  const rc = {}; for (const r of f) { const k = r.rep || '—'; rc[k] = (rc[k] || 0) + 1; }
  bars($('cRep'), Object.entries(rc).sort((a, b) => b[1] - a[1]));

  for (const fl of AUTO) {
    const el = $('ch_' + fl.id);
    if (fl.type === 'number') {
      const v = f.map(r => r.data?.[fl.id]).filter(x => typeof x === 'number');
      const sum = v.reduce((s, x) => s + x, 0);
      el.innerHTML = v.length ? `<div class="row"><span>Total</span><span></span><b>${sum.toLocaleString('en-US')}</b></div><div class="row"><span>Average</span><span></span><b>${(sum / v.length).toLocaleString('en-US', { maximumFractionDigits: 2 })}</b></div><div class="row"><span>Answers</span><span></span><b>${v.length}</b></div>` : '<p class="empty">No data yet</p>';
    } else if (CHOICE(fl)) bars(el, tally(f, fl));
  }
  $('log').innerHTML = f.map(r => `<tr data-id="${esc(r.id)}"><td>${esc(fmtDate(r.created_at))}</td>${LOGF.map((fl, i) => `<td>${i ? '' : '<b>'}${esc(show(r.data?.[fl.id]))}${i ? '' : '</b>'}</td>`).join('')}<td>${esc(r.rep || '—')}</td></tr>`).join('');
  $('logEmpty').style.display = f.length ? 'none' : 'block';
  if (current && $('ov').classList.contains('show')) { rows.some(x => x.id === current) ? showDetail(current, rows) : closeDetail(); }
}
for (const id of ['fPeriod', 'fRep']) $(id).addEventListener('change', render);
$('q').addEventListener('input', render);
$('log').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) showDetail(tr.dataset.id, rows); });

$('copy').addEventListener('click', async () => {
  const cell = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const lines = [['Date', 'Rep', ...ALL.map(f => f.label)].join('\t'),
    ...filtered().slice().reverse().map(r => [new Date(r.created_at).toLocaleString('en-GB'), r.rep || '', ...ALL.map(f => show(r.data?.[f.id]))].map(cell).join('\t'))];
  try { await navigator.clipboard.writeText(lines.join('\n')); $('copyMsg').textContent = `Copied ${lines.length - 1} visits — paste into Excel.`; }
  catch (e) { $('copyMsg').textContent = 'Copy was blocked by the browser.'; }
});

/* ---------- detail sheet ---------- */
let detailList = rows;
function showDetail(id, list) {
  detailList = list; const r = list.find(x => x.id === id); if (!r) return;
  if (current !== id) { delArm = false; $('dDel').textContent = 'Delete'; $('dMsg').textContent = ''; }
  current = id;
  $('dTitle').textContent = show(r.data?.[TITLE.id]) || 'Visit';
  const ed = r.updated_at && new Date(r.updated_at) - new Date(r.created_at) > 60000;
  $('dSub').textContent = `${fmtDate(r.created_at)}${r.rep ? ' · by ' + r.rep : ''}${ed ? ' · edited ' + fmtDate(r.updated_at) : ''}`;
  $('dList').innerHTML = ALL.filter(f => f !== TITLE).filter(f => { const v = r.data?.[f.id]; return v != null && v !== '' && !(Array.isArray(v) && !v.length); }).map(f => {
    const v = show(r.data[f.id]);
    const val = f.type === 'url' && /^https:\/\//i.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener">Open link</a>` : esc(v);
    return `<dt>${esc(f.label)}</dt><dd>${val}</dd>`;
  }).join('');
  $('dDel').classList.toggle('hide', me.role !== 'admin');
  $('ov').classList.add('show');
}
function closeDetail() { $('ov').classList.remove('show'); current = null; }
$('dClose').addEventListener('click', closeDetail);
$('ov').addEventListener('click', e => { if (e.target.id === 'ov') closeDetail(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('ov').classList.contains('show')) closeDetail(); });
$('dEdit').addEventListener('click', () => {
  const r = detailList.find(x => x.id === current); if (!r) return;
  fillForm(r.data || {}); editing = r.id; $('editBanner').classList.remove('hide'); $('save').textContent = 'Update visit'; msg('');
  store.set('lb_draft', { editing, data: readForm() });
  closeDetail(); location.hash = 'visit'; scrollTo({ top: 0 });
});
$('dDel').addEventListener('click', async () => {
  if (!delArm) { delArm = true; $('dDel').textContent = 'Tap again to delete'; return; }
  try { await rpc('delete_visit', { p_code: me.code, p_id: current }); closeDetail(); loadResults(); }
  catch (err) { $('dMsg').textContent = 'Could not delete: ' + err.message; }
});

/* ---------- admin: team ---------- */
async function loadTeam() {
  try {
    const us = await rpc('list_users', { p_code: me.code }) || [];
    $('team').innerHTML = us.map(u => `<tr><td>${esc(u.name)}</td><td>${u.role === 'admin' ? 'Admin' : 'Sales rep'}</td><td>${u.active ? 'Active' : 'Switched off'}</td><td>${u.id === me.id ? '' : `<button class="btn ghost" style="min-height:40px;padding:0 12px" data-u="${esc(u.id)}" data-a="${u.active ? '0' : '1'}">${u.active ? 'Switch off' : 'Switch on'}</button>`}</td></tr>`).join('');
    $('teamMsg').textContent = '';
  } catch (err) { authFail(err); $('teamMsg').textContent = err.server ? err.message : 'No connection.'; }
}
$('team').addEventListener('click', async e => {
  const b = e.target.closest('button[data-u]'); if (!b) return;
  try { await rpc('set_user_active', { p_code: me.code, p_id: b.dataset.u, p_active: b.dataset.a === '1' }); loadTeam(); }
  catch (err) { $('teamMsg').textContent = err.message; }
});
$('fAdd').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('addName').value.trim(), role = $('addRole').value, code = $('addCode').value.trim();
  if (!name) { $('addMsg').textContent = 'Add a name.'; $('addMsg').className = 'msg err'; return; }
  if (code.length < 6) { $('addMsg').textContent = 'Code needs 6+ characters.'; $('addMsg').className = 'msg err'; return; }
  try { await rpc('add_user', { p_code: me.code, p_name: name, p_role: role, p_new_code: code }); $('fAdd').reset(); $('addMsg').textContent = `Added ${name}.`; $('addMsg').className = 'msg ok'; loadTeam(); }
  catch (err) { $('addMsg').textContent = err.message; $('addMsg').className = 'msg err'; }
});

showOutbox();
boot();
})();

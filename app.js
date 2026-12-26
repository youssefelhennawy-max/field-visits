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
const show = v => Array.isArray(v) ? (v.length && typeof v[0] === 'object' ? v.length + '' : v.join(', ')) : (v ?? '');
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
  ? [['results', 'Live results'], ['visit', 'New entry'], ['team', 'Team']]
  : [['mine', 'My entries'], ['visit', 'New entry']];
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
const REP = ALL.filter(f => f.type === 'repeat');
const rowTitle = (rf, row) => { const t = rf.fields.find(x => x.title) || rf.fields[0]; return row?.[t.id] || ''; };
function fieldHTML(f, pre = '') {
  if (f.type === 'repeat') return `<div class="fld full" id="grp_${f.id}" tabindex="-1">${esc(f.label)}<div id="rows_${f.id}"></div><button type="button" class="btn ghost addrow" data-add="${f.id}">+ ${esc(f.add || 'Add')}</button></div>`;
  const id = pre + f.id;
  const req = f.required ? ' <span class="req">*</span>' : '';
  const wide = f.full || f.type === 'chips' || f.type === 'radio' || f.type === 'textarea';
  const cls = 'fld' + (wide ? ' full' : '');
  if (f.type === 'chips' || f.type === 'radio') {
    const t = f.type === 'chips' ? 'checkbox' : 'radio';
    return `<div class="${cls}" id="grp_${id}" tabindex="-1">${esc(f.label)}${req}<div class="chips">${(f.options || []).map(o => `<input type="${t}" name="${id}" id="${id}_${slug(o)}" value="${esc(o)}"><label for="${id}_${slug(o)}">${esc(o)}</label>`).join('')}</div></div>`;
  }
  let input;
  if (f.type === 'select') input = `<select id="${id}">${f.default ? '' : '<option value="">—</option>'}${(f.options || []).map(o => `<option${o === f.default ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${id}"${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}></textarea>`;
  else {
    const im = { number: ' inputmode="decimal" step="any"', tel: ' inputmode="tel"', email: ' inputmode="email"', url: ' inputmode="url"' }[f.type] || '';
    input = `<input id="${id}" type="${f.type || 'text'}"${im}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}>`;
  }
  return `<label class="${cls}">${esc(f.label)}${req}${input}</label>`;
}
$('sections').innerHTML = SECTIONS.map(s => `<fieldset><legend>${esc(s.title)}</legend><div class="grid">${s.fields.map(f => fieldHTML(f)).join('')}</div></fieldset>`).join('');

/* repeat rows */
let rowSeq = 0;
function addRow(rf, data) {
  const k = 'r' + (++rowSeq) + '_', box = $('rows_' + rf.id);
  const div = document.createElement('div'); div.className = 'rep-row'; div.dataset.k = k;
  div.innerHTML = `<h4>${esc(rf.label.replace(/s$/, ''))} ${box.children.length + 1}</h4><button type="button" class="btn ghost rm" data-rm>Remove</button><div class="grid">${rf.fields.map(x => fieldHTML(x, k)).join('')}</div>`;
  box.appendChild(div);
  if (data) setFields(rf.fields, data, k);
  return div;
}
function renumber(rf) { [...$('rows_' + rf.id).children].forEach((d, i) => d.querySelector('h4').textContent = rf.label.replace(/s$/, '') + ' ' + (i + 1)); }
$('sections').addEventListener('click', e => {
  const a = e.target.closest('[data-add]');
  if (a) { const rf = REP.find(x => x.id === a.dataset.add); const d = addRow(rf); d.querySelector('input,select,textarea')?.focus(); saveDraft(); return; }
  const rm = e.target.closest('[data-rm]');
  if (rm) { const d = rm.closest('.rep-row'), rf = REP.find(x => $('rows_' + x.id).contains(d)); d.remove(); renumber(rf); saveDraft(); }
});
function getFields(fields, pre = '') {
  const o = {};
  for (const f of fields) {
    const id = pre + f.id;
    if (f.type === 'repeat') o[f.id] = [...$('rows_' + f.id).children].map(d => getFields(f.fields, d.dataset.k)).filter(r => Object.values(r).some(v => v !== '' && v != null && !(Array.isArray(v) && !v.length) && v !== (f.fields.find(x => x.default)?.default)));
    else if (f.type === 'chips') o[f.id] = [...document.querySelectorAll(`input[name="${id}"]:checked`)].map(e => e.value);
    else if (f.type === 'radio') o[f.id] = document.querySelector(`input[name="${id}"]:checked`)?.value || '';
    else { const v = $(id).value.trim(); o[f.id] = f.type === 'number' ? (v === '' ? null : Number(v)) : v; }
  }
  return o;
}
function setFields(fields, o, pre = '') {
  for (const f of fields) {
    const id = pre + f.id;
    if (f.type === 'repeat') { $('rows_' + f.id).innerHTML = ''; const rs = o[f.id] || []; rs.forEach(r => addRow(f, r)); if (!rs.length) addRow(f); }
    else if (f.type === 'chips' || f.type === 'radio') document.querySelectorAll(`input[name="${id}"]`).forEach(e => e.checked = f.type === 'radio' ? o[f.id] === e.value : (o[f.id] || []).includes(e.value));
    else $(id).value = o[f.id] ?? (f.default || '');
  }
}
const readForm = () => getFields(ALL);
const fillForm = o => setFields(ALL, o);
function clearRows() { for (const rf of REP) $('rows_' + rf.id).innerHTML = ''; }
function resetForm() { $('f').reset(); clearRows(); for (const rf of REP) addRow(rf); editing = null; $('editBanner').classList.add('hide'); $('save').textContent = 'Save entry'; store.del('lb_draft'); }
const msg = (t, c) => { $('msg').textContent = t; $('msg').className = 'msg ' + (c || ''); };

// keep an unsent draft on the phone
const saveDraft = () => store.set('lb_draft', { editing, data: readForm() });
$('f').addEventListener('input', saveDraft);
const draft = store.get('lb_draft', null);
for (const rf of REP) addRow(rf);
if (draft?.data) { fillForm(draft.data); if (draft.editing) { editing = draft.editing; $('editBanner').classList.remove('hide'); $('save').textContent = 'Update entry'; } }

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
    if (f.type === 'repeat') {
      const divs = [...$('rows_' + f.id).children];
      for (const d of divs) { const r = getFields(f.fields, d.dataset.k);
        const filled = Object.entries(r).some(([k, x]) => x !== '' && x != null && x !== f.fields.find(y => y.id === k)?.default);
        if (!filled) continue;
        for (const sf of f.fields) if (sf.required && (r[sf.id] == null || r[sf.id] === '')) { msg(`Fill in “${sf.label}” for each ${f.label.replace(/s$/, '')}.`, 'err'); $(d.dataset.k + sf.id)?.focus(); return; } }
    }
  }
  const id = editing || uuid();
  const btn = $('save'); btn.disabled = true; msg('Saving…');
  try {
    await rpc('save_visit', { p_code: me.code, p_id: id, p_data: o });
    resetForm(); msg('Saved ✓ ' + show(o[TITLE.id]), 'ok'); setDot('on');
    if (me.role === 'admin') loadResults(); else { loadMine(); }
  } catch (err) {
    if (err.server) { msg('Not saved: ' + err.message, 'err'); authFail(err); }
    else { const q = outbox().filter(x => x.id !== id); q.push({ id, data: o }); store.set('lb_outbox', q); resetForm(); showOutbox(); setDot('bad'); msg('No signal — kept on this phone, will send automatically.', 'ok'); }
  }
  btn.disabled = false; scrollTo({ top: 0, behavior: 'smooth' });
  setTimeout(() => { if (/ok/.test($('msg').className)) msg(''); }, 6000);
});
$('newEntry').addEventListener('click', () => { if (editing) resetForm(); msg(''); });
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
  if (!f.options) { const n = {}; for (const k of Object.keys(c)) { const kk = k.trim(); n[kk] = (n[kk] || 0) + c[k]; } for (const k in c) delete c[k]; Object.assign(c, n); }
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
  $('headline').textContent = f.length ? `${f.length} client${f.length === 1 ? '' : 's'} visited` : 'Live results';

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
    } else bars(el, tally(f, fl).slice(0, 12));
  }
  renderSkus(f);
  $('log').innerHTML = f.map(r => `<tr data-id="${esc(r.id)}"><td>${esc(fmtDate(r.created_at))}</td>${LOGF.map((fl, i) => `<td>${i ? '' : '<b>'}${esc(show(r.data?.[fl.id]))}${i ? '' : '</b>'}</td>`).join('')}<td>${esc(r.rep || '—')}</td></tr>`).join('');
  $('logEmpty').style.display = f.length ? 'none' : 'block';
  if (current && $('ov').classList.contains('show')) { rows.some(x => x.id === current) ? showDetail(current, rows) : closeDetail(); }
}
const PER_WEEK = { Day: 7, Week: 1, Month: 12 / 52 };
function renderSkus(f) {
  const rf = REP[0]; if (!rf) { $('skuPanel').classList.add('hide'); return; }
  const g = {}; let n = 0;
  for (const r of f) for (const s of (r.data?.[rf.id] || [])) {
    n++; const key = String(s.name || '').trim().toLowerCase(); if (!key) continue;
    const a = g[key] || (g[key] = { name: String(s.name).trim(), clients: new Set(), prices: [], wk: 0 });
    a.clients.add(r.id);
    if (typeof s.price === 'number') a.prices.push(s.price);
    if (typeof s.cons === 'number') a.wk += s.cons * (PER_WEEK[s.consPer] ?? 1);
  }
  $('kSkus').textContent = n;
  const list = Object.values(g).sort((a, b) => b.clients.size - a.clients.size || b.wk - a.wk);
  const f2 = x => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
  $('skuAgg').innerHTML = list.map(a => { const p = a.prices, avg = p.length ? p.reduce((s, x) => s + x, 0) / p.length : null;
    return `<tr><td><b>${esc(a.name)}</b></td><td>${a.clients.size}</td><td>${avg == null ? '—' : f2(avg)}</td><td>${p.length ? f2(Math.min(...p)) + ' – ' + f2(Math.max(...p)) : '—'}</td><td>${a.wk ? Math.round(a.wk).toLocaleString('en-US') : '—'}</td></tr>`; }).join('');
  $('skuEmpty').style.display = list.length ? 'none' : 'block';
}
for (const id of ['fPeriod', 'fRep']) $(id).addEventListener('change', render);
$('q').addEventListener('input', render);
$('log').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) showDetail(tr.dataset.id, rows); });

$('copy').addEventListener('click', async () => {
  const cell = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const flat = ALL.filter(f => f.type !== 'repeat'), rf = REP[0];
  const head = ['Date', 'Rep', ...flat.map(f => f.label), ...(rf ? rf.fields.map(x => x.label) : [])];
  const lines = [head.join('\t')];
  for (const r of filtered().slice().reverse()) {
    const base = [new Date(r.created_at).toLocaleString('en-GB'), r.rep || '', ...flat.map(f => show(r.data?.[f.id]))];
    const skus = rf ? (r.data?.[rf.id] || []) : [];
    if (!skus.length) lines.push([...base, ...(rf ? rf.fields.map(() => '') : [])].map(cell).join('\t'));
    for (const s of skus) lines.push([...base, ...rf.fields.map(x => s[x.id])].map(cell).join('\t'));
  }
  try { await navigator.clipboard.writeText(lines.join('\n')); $('copyMsg').textContent = `Copied ${lines.length - 1} rows (one per SKU) — paste into Excel.`; }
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
    if (f.type === 'repeat') return `<dt class="full" style="grid-column:1/-1">${esc(f.label)}</dt><dd style="grid-column:1/-1"><table class="stack"><thead><tr>${f.fields.filter(x => x.id !== 'consPer').map(x => `<th>${esc(x.label)}</th>`).join('')}</tr></thead><tbody>${r.data[f.id].map(s => `<tr>${f.fields.filter(x => x.id !== 'consPer').map(x => `<td>${esc(x.id === 'cons' && s.cons != null ? s.cons + ' / ' + (s.consPer || 'week').toLowerCase() : show(s[x.id]))}</td>`).join('')}</tr>`).join('')}</tbody></table></dd>`;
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
  fillForm(r.data || {}); editing = r.id; $('editBanner').classList.remove('hide'); $('save').textContent = 'Update entry'; msg('');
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
    $('team').innerHTML = us.map(u => `<tr><td>${esc(u.name)}</td><td>${u.role === 'admin' ? 'Admin' : 'Sales rep'}</td><td>${u.active ? 'Active' : 'Switched off'}</td><td style="white-space:nowrap"><button class="btn ghost" style="min-height:40px;padding:0 12px" data-code="${esc(u.id)}" data-n="${esc(u.name)}">Change code</button> ${u.id === me.id ? '' : `<button class="btn ghost" style="min-height:40px;padding:0 12px" data-u="${esc(u.id)}" data-a="${u.active ? '0' : '1'}">${u.active ? 'Switch off' : 'Switch on'}</button>`}</td></tr><tr class="hide" id="cc_${esc(u.id)}"><td colspan="4"><form data-cc="${esc(u.id)}" style="display:flex;flex-wrap:wrap;gap:8px;align-items:end"><label class="fld" style="flex:1 1 200px">New code for ${esc(u.name)} (6+ characters)<input autocomplete="off"></label><button class="btn primary" type="submit">Save code</button></form></td></tr>`).join('');
  } catch (err) { authFail(err); $('teamMsg').textContent = err.server ? err.message : 'No connection.'; }
}
$('team').addEventListener('click', e => {
  const c = e.target.closest('button[data-code]'); if (!c) return;
  const row = $('cc_' + c.dataset.code); row.classList.toggle('hide'); row.querySelector('input').focus();
});
$('team').addEventListener('submit', async e => {
  const f = e.target.closest('form[data-cc]'); if (!f) return; e.preventDefault();
  const id = f.dataset.cc, code = f.querySelector('input').value.trim();
  if (code.length < 6) { $('teamMsg').textContent = 'Code needs 6+ characters.'; return; }
  try {
    await rpc('set_user_code', { p_code: me.code, p_id: id, p_new_code: code });
    if (id === me.id) { me.code = code; store.set('lb_session', me); }
    $('teamMsg').className = 'msg ok'; $('teamMsg').textContent = 'Code changed. The old code no longer works.'; loadTeam();
  } catch (err) { $('teamMsg').className = 'msg err'; $('teamMsg').textContent = err.message; }
});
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

// ===== Admin overview page =====
(async function () {
  const $ = id => document.getElementById(id);
  const me = await ASQ.ready();
  if (!me) { location.replace('signin.html'); return; }
  if (me.role !== 'Admin') { location.replace('working-hours.html'); return; }
  const fail = e => { console.error(e); alert('Something went wrong. Check your internet connection and try again.'); };

  // ---- helpers (same rules as the working hours page) ----
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const fmt = m => { m = Math.max(0, Math.round(m)); return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm'; };
  const t12 = t => { if (!t) return '—'; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + pad(m) + ' ' + ap; };
  const worked = e => { let d = toMin(e.end) - toMin(e.start); if (d < 0) d += 1440; return Math.max(0, d - (e.breakMin || 0)); };
  const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dshort = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const DEF = { shiftS: '09:00', daily: 9 };
  const statusOf = (e, p) => toMin(e.start) > toMin(p.shiftS || DEF.shiftS) + 10 ? 'late' : worked(e) < (p.daily || DEF.daily) * 60 - 15 ? 'short' : 'ok';
  const TAG = { late: '<span class="tag late">Late login</span>', short: '<span class="tag short">Short day</span>', ok: '<span class="tag ok">On time</span>' };

  $('who').textContent = me.name;
  $('today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (ASQ.mode === 'local') $('modeNote').classList.remove('hidden');
  $('btnLogout').onclick = async () => { try { await ASQ.signOut(); } catch (e) {} ASQ.clearSession(); location.href = 'signin.html'; };

  // ---- load everyone ----
  let team = [], holidays = [];
  async function loadAll() {
    const people = await Promise.all(ASQ_USERS.map(async u => {
      const [profile, entries, tasks, live] = await Promise.all([
        ASQ.getProfile(u.username), ASQ.list(u.username, 'entries'), ASQ.list(u.username, 'tasks'), ASQ.getLive(u.username)
      ]);
      return { ...u, profile: profile || {}, entries, tasks, live };
    }));
    team = people;
    holidays = (await ASQ.listHolidays()).filter(h => h.username !== me.username);   // employees' requests only
  }

  // ---- periods ----
  let period = 'week';
  function range(p) {
    const now = new Date();
    if (p === 'week') { const s = monday(now), e = new Date(s); e.setDate(e.getDate() + 6); return [ymd(s), ymd(e), 'Week of ' + s.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })]; }
    if (p === 'month') return [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)), now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })];
    return ['2000-01-01', '2100-01-01', 'All records'];
  }
  function stats(emp, p) {
    const [s, e] = range(p);
    const list = emp.entries.filter(x => x.date >= s && x.date <= e).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    let total = 0, late = 0, short = 0; const days = new Set();
    list.forEach(x => { total += worked(x); days.add(x.date); const st = statusOf(x, emp.profile); if (st === 'late') late++; else if (st === 'short') short++; });
    const tasksDone = emp.tasks.filter(t => t.date >= s && t.date <= e && t.status === 'Done').length;
    const hol = holidays.filter(h => h.username === emp.username && h.status === 'Approved' && h.to >= s && h.from <= e).reduce((n, h) => n + (h.days || 0), 0);
    return { list, total, late, short, days: days.size, tasksDone, hol };
  }
  const nowTag = l => !l ? '<span class="tag" style="background:var(--soft);color:var(--muted)">Not working</span>'
    : l.breakStart ? '<span class="tag pend">On break</span>' : '<span class="tag ok">Working</span>';

  // ---- team table ----
  function renderTeam() {
    const [, , label] = range(period);
    $('teamPeriod').textContent = label;
    const tb = $('teamRows'); tb.innerHTML = '';
    let teamTotal = 0;
    team.forEach(emp => {
      const st = stats(emp, period); teamTotal += st.total;
      const p = emp.profile, sub = [p.desig || (emp.role === 'Admin' ? 'Admin' : ''), p.dept].filter(Boolean).join(' · ') || emp.username;
      tb.insertAdjacentHTML('beforeend', `<tr>
        <td><div class="emp-name">${esc(p.name || emp.name)}${emp.role === 'Admin' ? ' <span class="tag prog">Admin</span>' : ''}</div><div class="emp-sub">${esc(sub)}</div></td>
        <td>${nowTag(emp.live)}</td><td class="num">${st.days}</td><td class="num">${fmt(st.total)}</td>
        <td class="num">${fmt(st.days ? st.total / st.days : 0)}</td><td class="num">${st.late}</td><td class="num">${st.short}</td>
        <td class="num">${st.tasksDone}</td><td class="num">${st.hol}</td>
        <td><button class="ghost small" data-view="${esc(emp.username)}">View</button></td></tr>`);
    });
    $('teamTotal').textContent = fmt(teamTotal);
    document.querySelectorAll('#teamTabs button').forEach(b => b.classList.toggle('on', b.dataset.p === period));

    $('sEmp').textContent = team.length;
    $('sNow').textContent = team.filter(e => e.live).length;
    $('sWeek').textContent = fmt(team.reduce((n, e) => n + stats(e, 'week').total, 0));
    $('sPend').textContent = holidays.filter(h => h.status === 'Pending').length;
  }
  document.querySelectorAll('#teamTabs button').forEach(b => b.onclick = () => { period = b.dataset.p; renderTeam(); });
  $('btnRefresh').onclick = async () => { try { await loadAll(); renderTeam(); renderHolidays(); } catch (e) { fail(e); } };
  $('btnTeamCsv').onclick = () => {
    const [s] = range(period);
    const rows = [['Employee', 'Username', 'Designation', 'Department', 'Days', 'Total hours', 'Avg hours/day', 'Late logins', 'Short days', 'Tasks done', 'Holiday days']];
    team.forEach(emp => { const st = stats(emp, period); rows.push([emp.profile.name || emp.name, emp.username, emp.profile.desig || '', emp.profile.dept || '', st.days, (st.total / 60).toFixed(2), (st.days ? st.total / st.days / 60 : 0).toFixed(2), st.late, st.short, st.tasksDone, st.hol]); });
    const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'team-hours-' + period + '-' + s + '.csv'; a.click();
  };

  // ---- employee detail ----
  let viewEmp = null, viewPeriod = 'week';
  function renderDetail() {
    const emp = viewEmp, st = stats(emp, viewPeriod), [, , label] = range(viewPeriod), p = emp.profile;
    $('ovTitle').textContent = (p.name || emp.name) + ' – ' + label;
    $('ovWho').textContent = [p.desig, p.dept, p.email, p.phone].filter(Boolean).join(' · ') || emp.username;
    const tb = $('ovRows'); tb.innerHTML = st.list.length ? '' : '<tr><td colspan="7" class="empty">No records for this period.</td></tr>';
    st.list.forEach(x => {
      const dl = new Date(x.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      const tasks = emp.tasks.filter(t => t.date === x.date).map(t => t.text).join(', ');
      tb.insertAdjacentHTML('beforeend', `<tr><td>${esc(dl)}</td><td>${t12(x.start)}</td><td>${t12(x.end)}</td><td class="num">${+x.breakMin || 0}m</td><td class="num">${fmt(worked(x))}</td><td>${TAG[statusOf(x, p)]}</td><td class="tasks-cell">${esc(tasks) || '—'}</td></tr>`);
    });
    $('ovDays').textContent = st.days; $('ovTotal').textContent = fmt(st.total); $('ovFoot').textContent = fmt(st.total);
    $('ovAvg').textContent = fmt(st.days ? st.total / st.days : 0); $('ovLate').textContent = st.late; $('ovShort').textContent = st.short; $('ovTasks').textContent = st.tasksDone;
    document.querySelectorAll('#ovTabs button').forEach(b => b.classList.toggle('on', b.dataset.p === viewPeriod));
  }
  $('teamRows').addEventListener('click', e => {
    const b = e.target.closest('button[data-view]'); if (!b) return;
    viewEmp = team.find(x => x.username === b.dataset.view); viewPeriod = period;
    renderDetail(); $('ovBack').classList.remove('hidden'); $('ovClose').focus();
  });
  document.querySelectorAll('#ovTabs button').forEach(b => b.onclick = () => { viewPeriod = b.dataset.p; renderDetail(); });
  $('ovClose').onclick = () => $('ovBack').classList.add('hidden');
  $('ovPrint').onclick = () => window.print();

  // ---- holiday approvals ----
  let hlFilter = 'Pending';
  const statusClass = s => s === 'Approved' ? 'ok' : s === 'Not approved' ? 'short' : 'pend';
  function renderHolidays() {
    const list = holidays.filter(h => hlFilter === 'all' || h.status === hlFilter).sort((a, b) => (b.created || 0) - (a.created || 0));
    const tb = $('hlRows');
    tb.innerHTML = list.length ? '' : `<tr><td colspan="8" class="empty">${hlFilter === 'Pending' ? 'No pending holiday requests.' : 'No holiday requests yet.'}</td></tr>`;
    list.forEach(h => {
      const pending = h.status === 'Pending';
      tb.insertAdjacentHTML('beforeend', `<tr>
        <td><div class="emp-name">${esc(h.name)}</div><div class="emp-sub">${esc(h.username)}</div></td>
        <td>${esc(dshort(h.from))}${h.to !== h.from ? ' – ' + esc(dshort(h.to)) : ''}</td><td class="num">${esc(h.days)}</td><td>${esc(h.type)}</td>
        <td class="tasks-cell">${esc(h.reason)}</td><td><span class="tag ${statusClass(h.status)}">${esc(h.status)}</span></td>
        <td>${pending ? `<input class="note-in" data-note="${esc(h.id)}" placeholder="Optional note">` : `<span class="tasks-cell">${esc(h.adminNote) || '—'}</span>`}</td>
        <td><div class="act">${pending
          ? `<button class="small approve" data-id="${esc(h.id)}" data-s="Approved">Approve</button><button class="small reject" data-id="${esc(h.id)}" data-s="Not approved">Not approve</button>`
          : `<button class="ghost small" data-id="${esc(h.id)}" data-s="Pending" title="Move back to pending">Undo</button>`}</div></td></tr>`);
    });
    document.querySelectorAll('#hlTabs button').forEach(b => b.classList.toggle('on', b.dataset.f === hlFilter));
  }
  document.querySelectorAll('#hlTabs button').forEach(b => b.onclick = () => { hlFilter = b.dataset.f; renderHolidays(); });
  $('hlRows').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const id = b.dataset.id, status = b.dataset.s, h = holidays.find(x => x.id === id); if (!h) return;
    const noteEl = document.querySelector(`[data-note="${CSS.escape(id)}"]`);
    const patch = { status, adminNote: status === 'Pending' ? '' : (noteEl ? noteEl.value.trim() : ''), decidedBy: me.name, decidedAt: Date.now() };
    try { await ASQ.updateHoliday(id, patch); Object.assign(h, patch); renderHolidays(); renderTeam(); } catch (x) { fail(x); }
  });

  // ---- documents: stored only in this browser (IndexedDB) ----
  const DB_NAME = 'asq_admin_docs', STORE = 'docs';
  const openDb = () => new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  async function tx(mode, fn) {
    const db = await openDb();
    return new Promise((res, rej) => {
      const t = db.transaction(STORE, mode), s = t.objectStore(STORE), out = fn(s);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error);
    });
  }
  const docKey = me.username;   // documents belong to the signed-in admin
  let docs = [];
  const urls = [];
  async function loadDocs() { const all = await tx('readonly', s => s.getAll()); docs = (all || []).filter(d => d.owner === docKey).sort((a, b) => b.added - a.added); }
  function renderDocs() {
    urls.splice(0).forEach(u => URL.revokeObjectURL(u));
    const box = $('docList');
    $('docCount').textContent = docs.length ? docs.length + ' document' + (docs.length > 1 ? 's' : '') : '';
    box.innerHTML = docs.length ? '' : '<p class="muted">No documents saved yet.</p>';
    docs.forEach(d => {
      const url = URL.createObjectURL(d.blob); urls.push(url);
      const isImg = d.mime.startsWith('image/');
      box.insertAdjacentHTML('beforeend', `<div class="doc">
        <div class="doc-thumb">${isImg ? `<img src="${url}" alt="${esc(d.label)}">` : 'PDF'}</div>
        <div class="doc-body"><b>${esc(d.label)}</b><span class="muted">${esc(d.type)} · ${(d.size / 1024).toFixed(0)} KB · ${new Date(d.added).toLocaleDateString()}</span>
        <div class="act"><button class="ghost small" data-doc="view" data-id="${d.id}">View</button>
        <a class="btn ghost small" href="${url}" download="${esc(d.fileName)}">Download</a>
        <button class="small reject" data-doc="del" data-id="${d.id}">Delete</button></div></div></div>`);
    });
  }
  $('btnDoc').onclick = async () => {
    const f = $('dFile').files[0];
    if (!f) return alert('Please choose a file.');
    if (!(f.type.startsWith('image/') || f.type === 'application/pdf')) return alert('Please choose an image or a PDF.');
    if (f.size > 10 * 1024 * 1024) return alert('The file is larger than 10 MB.');
    const type = $('dType').value, label = $('dName').value.trim() || type;
    const doc = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), owner: docKey, type, label, fileName: f.name, mime: f.type, size: f.size, added: Date.now(), blob: f };
    try { await tx('readwrite', s => s.put(doc)); $('dFile').value = ''; $('dName').value = ''; await loadDocs(); renderDocs(); }
    catch (e) { fail(e); }
  };
  $('docList').addEventListener('click', async e => {
    const b = e.target.closest('button[data-doc]'); if (!b) return;
    const d = docs.find(x => x.id === b.dataset.id); if (!d) return;
    if (b.dataset.doc === 'del') {
      if (!confirm('Delete "' + d.label + '" from this browser? This cannot be undone.')) return;
      try { await tx('readwrite', s => s.delete(d.id)); await loadDocs(); renderDocs(); } catch (x) { fail(x); }
    } else {
      const url = URL.createObjectURL(d.blob); urls.push(url);
      $('docTitle').textContent = d.label;
      $('docView').innerHTML = d.mime.startsWith('image/') ? `<img src="${url}" alt="${esc(d.label)}">` : `<iframe src="${url}" title="${esc(d.label)}"></iframe>`;
      $('docBack').classList.remove('hidden');
    }
  });
  $('docClose').onclick = () => { $('docBack').classList.add('hidden'); $('docView').innerHTML = ''; };

  // close windows with Esc / outside click
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('ovBack').classList.add('hidden'); $('docClose').click(); } });
  ['ovBack', 'docBack'].forEach(id => $(id).addEventListener('click', e => { if (e.target.id === id) id === 'docBack' ? $('docClose').click() : $('ovBack').classList.add('hidden'); }));

  // ---- start ----
  try { await loadAll(); } catch (e) { console.error(e); $('loading').textContent = 'Could not load team data. Check your internet connection and refresh.'; return; }
  renderTeam(); renderHolidays();
  try { await loadDocs(); } catch (e) { console.error(e); }
  renderDocs();
  $('loading').remove();
  setInterval(async () => { try { await loadAll(); renderTeam(); if (!document.querySelector('.note-in:focus')) renderHolidays(); } catch (e) {} }, 60000);
})();

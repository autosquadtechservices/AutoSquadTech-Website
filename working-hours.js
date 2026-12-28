// ===== Working hours page =====
(async function () {
  const $ = id => document.getElementById(id);
  const me = await ASQ.ready();
  if (!me) { location.replace('signin.html'); return; }
  const user = me.username, role = me.role, loginName = me.name, isAdmin = role === 'Admin';
  const LIVE = 'asq_live_' + user;   // the running timer stays on this device
  const loadLocal = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } };
  const saveLocal = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const fail = e => { console.error(e); alert('Could not save. Check your internet connection and try again.'); };

  // ---- helpers ----
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const fmt = m => { m = Math.max(0, Math.round(m)); return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm'; };
  const t12 = t => { if (!t) return '—'; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + pad(m) + ' ' + ap; };
  const worked = e => { let d = toMin(e.end) - toMin(e.start); if (d < 0) d += 1440; return Math.max(0, d - (e.breakMin || 0)); };
  const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dshort = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  // ---- load data ----
  let entries = [], tasks = [], holidays = [], saved = null;
  // the admin sees employees' requests; employees see their own
  const loadHolidays = async () => isAdmin ? (await ASQ.listHolidays()).filter(h => h.username !== user) : ASQ.listHolidays(user);
  try {
    [entries, tasks, holidays, saved] = await Promise.all([
      ASQ.list(user, 'entries'), ASQ.list(user, 'tasks'), loadHolidays(), ASQ.getProfile(user)
    ]);
  } catch (e) { console.error(e); $('loading').textContent = 'Could not load your data. Check your internet connection and refresh.'; return; }
  let prof = Object.assign({ name: loginName, phone: '', desig: isAdmin ? 'Admin' : '', dept: '', email: '', shiftS: '09:00', shiftE: '18:00', daily: 9, weekly: 45 }, saved || {});
  let live = loadLocal(LIVE, null);
  if (ASQ.mode === 'demo') document.querySelector('.nav-links a[href="training.html"]').href = 'training.html?demo=1';
  if (isAdmin) {
    $('navAdmin').classList.remove('hidden');
    $('portalLabel').textContent = 'Admin portal';
    $('hlTitle').textContent = 'Employees holiday requests';
    $('hlForm').classList.add('hidden');
    $('hlHead').innerHTML = '<tr><th class="cbx"></th><th>Employee</th><th>Dates</th><th class="num">Days</th><th>Type</th><th>Reason</th><th>Status</th><th>Note to employee</th><th>Decision</th></tr>';
    $('hlWrap').classList.add('hl-scroll'); $('hlCount').classList.remove('hidden');
  }

  const liveMin = () => {
    if (!live) return 0;
    const now = Date.now(), brk = live.breakMin * 60000 + (live.breakStart ? now - live.breakStart : 0);
    return Math.max(0, (now - live.start - brk) / 60000);
  };
  function setLive(v) { live = v; saveLocal(LIVE, v); ASQ.setLive(user, v).catch(console.error); }

  // ---- auto-start: signin.html leaves the sign-in time here ----
  const pending = sessionStorage.getItem('asq_login_at');
  if (pending) {
    sessionStorage.removeItem('asq_login_at');
    if (!live) setLive({ start: +pending || Date.now(), breakStart: null, breakMin: 0 });
  }

  let weekStart = monday(new Date());
  $('today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  $('mDate').value = ymd(new Date());
  $('kDate').value = ymd(new Date());
  $('hFrom').value = $('hTo').value = ymd(new Date());

  // ---- daily tasks ----
  const tasksOn = d => tasks.filter(t => t.date === d);
  async function addTask() {
    const text = $('kText').value.trim(), date = $('kDate').value;
    if (!text || !date) return alert('Please enter the task and date.');
    try {
      tasks.push(await ASQ.add(user, 'tasks', { date, text, hours: Math.max(0, +$('kTime').value || 0), status: $('kStatus').value }));
      $('kText').value = ''; $('kTime').value = ''; $('kText').focus(); render();
    } catch (e) { fail(e); }
  }
  $('btnTask').onclick = addTask;
  $('kText').addEventListener('keydown', e => { if (e.key === 'Enter') addTask(); });
  $('kDate').onchange = () => render();
  $('taskList').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const id = b.dataset.id, t = tasks.find(x => x.id === id); if (!t) return;
    try {
      if (b.dataset.act === 'del') { await ASQ.remove(user, 'tasks', id); tasks = tasks.filter(x => x.id !== id); }
      else { const status = t.status === 'Done' ? 'In progress' : 'Done'; await ASQ.update(user, 'tasks', id, { status }); t.status = status; }
      render();
    } catch (x) { fail(x); }
  });
  function renderTasks() {
    const d = $('kDate').value || ymd(new Date()), list = tasksOn(d), ul = $('taskList');
    const label = d === ymd(new Date()) ? 'today' : new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    const hrs = list.reduce((s, t) => s + (+t.hours || 0), 0), done = list.filter(t => t.status === 'Done').length;
    $('taskSummary').textContent = list.length ? `${done} of ${list.length} done ${label}${hrs ? ' · ' + hrs + 'h logged' : ''}` : '';
    ul.innerHTML = list.length ? '' : `<li class="empty" style="justify-content:center;border:0">No tasks added for ${esc(label)} yet.</li>`;
    list.forEach(t => ul.insertAdjacentHTML('beforeend',
      `<li><span class="t">${esc(t.text)}</span><span class="d">${t.hours ? esc(t.hours) + 'h' : ''}</span>
       <button class="tag ${t.status === 'Done' ? 'ok' : 'prog'}" style="border:0;cursor:pointer" title="Change status" data-act="toggle" data-id="${esc(t.id)}">${esc(t.status)}</button>
       <button class="x" title="Delete" data-act="del" data-id="${esc(t.id)}">×</button></li>`));
  }

  // ---- holiday requests ----
  async function requestHoliday() {
    const from = $('hFrom').value, to = $('hTo').value, type = $('hType').value, reason = $('hReason').value.trim();
    if (!from || !to) return alert('Please choose the From and To dates.');
    if (to < from) return alert('The To date must be on or after the From date.');
    const days = asqLeaveDays(from, to);
    if (!days) return alert('These dates are already days off (Sunday or a public holiday), so you do not need to request leave.');
    if (!reason) return alert('Please add a short reason.');
    try {
      holidays.push(await ASQ.addHoliday({ username: user, name: prof.name || loginName, from, to, days, type, reason, status: 'Pending', adminNote: '', created: Date.now() }));
      $('hReason').value = ''; renderHolidays();
    } catch (e) { fail(e); }
  }
  $('btnHoliday').onclick = requestHoliday;
  $('hlRows').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    if (isAdmin) {
      const noteEl = document.querySelector(`[data-note="${CSS.escape(b.dataset.id)}"]`);
      try { await decide([b.dataset.id], b.dataset.s, noteEl ? noteEl.value.trim() : ''); selected.delete(b.dataset.id); renderHolidays(); } catch (x) { fail(x); }
      return;
    }
    if (!confirm('Cancel this holiday request?')) return;
    try { await ASQ.removeHoliday(b.dataset.id); holidays = holidays.filter(h => h.id !== b.dataset.id); renderHolidays(); } catch (x) { fail(x); }
  });
  const statusClass = s => s === 'Approved' ? 'ok' : s === 'Not approved' ? 'short' : 'pend';
  // ---- admin: bulk decisions ----
  const selected = new Set();
  function updateBulk() {
    const pending = holidays.filter(h => h.status === 'Pending');
    $('bulkCount').textContent = selected.size + ' selected';
    $('bulkApprove').disabled = $('bulkReject').disabled = selected.size === 0;
    $('hlAll').checked = pending.length > 0 && pending.every(h => selected.has(h.id));
    $('hlAll').indeterminate = selected.size > 0 && !$('hlAll').checked;
  }
  async function decide(ids, status, note) {
    const at = Date.now();
    await Promise.all(ids.map(async id => {
      const h = holidays.find(x => x.id === id); if (!h) return;
      const patch = { status, adminNote: status === 'Pending' ? '' : note, decidedBy: loginName, decidedAt: at };
      await ASQ.updateHoliday(id, patch); Object.assign(h, patch);
    }));
  }
  if (isAdmin) {
    $('hlRows').addEventListener('change', e => {
      const c = e.target.closest('input[data-pick]'); if (!c) return;
      c.checked ? selected.add(c.dataset.pick) : selected.delete(c.dataset.pick);
      c.closest('tr').classList.toggle('sel', c.checked); updateBulk();
    });
    $('hlAll').onchange = () => { holidays.filter(h => h.status === 'Pending').forEach(h => $('hlAll').checked ? selected.add(h.id) : selected.delete(h.id)); renderHolidays(); };
    const bulk = async status => {
      const ids = [...selected]; if (!ids.length) return;
      if (!confirm(`${status === 'Approved' ? 'Approve' : 'Not approve'} ${ids.length} holiday request${ids.length > 1 ? 's' : ''}?`)) return;
      $('bulkApprove').disabled = $('bulkReject').disabled = true;
      try { await decide(ids, status, $('bulkNote').value.trim()); } catch (x) { fail(x); }
      selected.clear(); $('bulkNote').value = ''; renderHolidays();
    };
    $('bulkApprove').onclick = () => bulk('Approved');
    $('bulkReject').onclick = () => bulk('Not approved');
  }
  function renderHolidays() {
    const list = holidays.slice().sort((a, b) => b.from.localeCompare(a.from)), tb = $('hlRows');
    const pend = list.filter(h => h.status === 'Pending').length, appr = list.filter(h => h.status === 'Approved');
    if (isAdmin) {
      list.sort((a, b) => (a.status === 'Pending') === (b.status === 'Pending') ? (b.created || 0) - (a.created || 0) : a.status === 'Pending' ? -1 : 1);
      $('hlSummary').textContent = list.length ? `${pend} pending · ${list.length} total` : '';
      [...selected].forEach(id => { const x = holidays.find(y => y.id === id); if (!x || x.status !== 'Pending') selected.delete(id); });
      tb.innerHTML = list.length ? '' : '<tr><td colspan="9" class="empty">No holiday requests from employees yet.</td></tr>';
      list.forEach(h => {
        const p = h.status === 'Pending', on = selected.has(h.id);
        tb.insertAdjacentHTML('beforeend', `<tr class="${on ? 'sel' : ''}">
          <td class="cbx">${p ? `<input type="checkbox" data-pick="${esc(h.id)}" ${on ? 'checked' : ''} aria-label="Select ${esc(h.name)}'s request">` : ''}</td>
          <td><div class="emp-name">${esc(h.name)}</div><div class="emp-sub">${esc(h.username)}</div></td>
          <td>${esc(dshort(h.from))}${h.to !== h.from ? ' – ' + esc(dshort(h.to)) : ''}</td><td class="num">${asqLeaveDays(h.from, h.to)}</td><td>${esc(h.type)}</td>
          <td class="tasks-cell">${esc(h.reason)}</td><td><span class="tag ${statusClass(h.status)}">${esc(h.status)}</span></td>
          <td>${p ? `<input class="note-in" data-note="${esc(h.id)}" placeholder="Optional note">` : `<span class="tasks-cell">${esc(h.adminNote) || '—'}</span>`}</td>
          <td><div class="act">${p
            ? `<button class="small approve" data-id="${esc(h.id)}" data-s="Approved">Approve</button><button class="small reject" data-id="${esc(h.id)}" data-s="Not approved">Not approve</button>`
            : `<button class="ghost small" data-id="${esc(h.id)}" data-s="Pending" title="Move back to pending">Undo</button>`}</div></td></tr>`);
      });
      $('hlCount').textContent = list.length ? `Showing ${list.length} request${list.length > 1 ? 's' : ''}${list.length > 4 ? ' – scroll to see all' : ''}` : '';
      $('bulkBar').classList.toggle('hidden', pend === 0);
      updateBulk();
      return;
    }
    $('hlSummary').textContent = list.length ? `${appr.reduce((s, h) => s + asqLeaveDays(h.from, h.to), 0)} day(s) approved · ${pend} pending` : '';
    tb.innerHTML = list.length ? '' : '<tr><td colspan="7" class="empty">No holiday requests yet.</td></tr>';
    list.forEach(h => tb.insertAdjacentHTML('beforeend',
      `<tr><td>${esc(dshort(h.from))}${h.to !== h.from ? ' – ' + esc(dshort(h.to)) : ''}</td><td class="num">${asqLeaveDays(h.from, h.to)}</td><td>${esc(h.type)}</td>
       <td class="tasks-cell">${esc(h.reason)}</td><td><span class="tag ${statusClass(h.status)}">${esc(h.status)}</span></td>
       <td class="tasks-cell">${esc(h.adminNote) || '—'}</td>
       <td>${h.status === 'Pending' ? `<button class="x" title="Cancel request" data-id="${esc(h.id)}">×</button>` : ''}</td></tr>`));
  }

  // ---- profile ----
  function showProfile() {
    const nm = prof.name || loginName;
    $('hello').textContent = 'Welcome, ' + nm.split(' ')[0];
    $('who').textContent = nm;
    $('pName').textContent = prof.name || 'Add your name';
    $('pRole').textContent = [prof.desig, prof.dept].filter(Boolean).join(' · ') || 'Designation · Department';
    $('pAvatar').textContent = (nm.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2) || 'E').toUpperCase();
    $('pEmail').textContent = prof.email || '—';
    $('pPhone').textContent = prof.phone || '—';
    $('pShift').textContent = t12(prof.shiftS) + ' – ' + t12(prof.shiftE);
    $('pDaily').textContent = prof.daily + ' hours';
    $('pWeekly').textContent = prof.weekly + ' hours';
    $('mStart').value = prof.shiftS; $('mEnd').value = prof.shiftE;
  }
  const fields = { fName: 'name', fPhone: 'phone', fDesig: 'desig', fDept: 'dept', fEmail: 'email', fShiftS: 'shiftS', fShiftE: 'shiftE', fDaily: 'daily', fWeekly: 'weekly' };
  $('btnEdit').onclick = () => {
    for (const f in fields) $(f).value = prof[fields[f]];
    $('profView').classList.add('hidden'); $('profEdit').classList.remove('hidden'); $('btnEdit').classList.add('hidden');
  };
  const closeEdit = () => { $('profView').classList.remove('hidden'); $('profEdit').classList.add('hidden'); $('btnEdit').classList.remove('hidden'); };
  $('btnCancel').onclick = closeEdit;
  $('btnSave').onclick = async () => {
    for (const f in fields) prof[fields[f]] = $(f).value.trim();
    prof.daily = +prof.daily || 9; prof.weekly = +prof.weekly || 45;
    prof.shiftS = prof.shiftS || '09:00'; prof.shiftE = prof.shiftE || '18:00';
    try { await ASQ.saveProfile(user, prof); closeEdit(); showProfile(); render(); } catch (e) { fail(e); }
  };

  // ---- start / break / stop ----
  async function endSession() {
    if (!live) return;
    const l = { ...live };
    if (l.breakStart) { l.breakMin += (Date.now() - l.breakStart) / 60000; l.breakStart = null; }
    const s = new Date(l.start), e = new Date();
    entries.push(await ASQ.add(user, 'entries', { date: ymd(s), start: hm(s), end: hm(e), breakMin: Math.round(l.breakMin) }));
    setLive(null);
  }
  $('btnIn').onclick = () => { setLive({ start: Date.now(), breakStart: null, breakMin: 0 }); render(); };
  $('btnBreak').onclick = () => {
    if (!live) return;
    const l = { ...live };
    if (l.breakStart) { l.breakMin += (Date.now() - l.breakStart) / 60000; l.breakStart = null; } else l.breakStart = Date.now();
    setLive(l); render();
  };
  $('btnOut').onclick = async () => { try { await endSession(); render(); } catch (e) { fail(e); } };
  $('btnLogout').onclick = async () => {
    if (ASQ.mode === 'demo') { location.href = 'working-hours.html'; return; }
    if (live && !confirm('Log out and record your logout time now?')) return;
    try { await endSession(); } catch (e) { return fail(e); }
    try { await ASQ.signOut(); } catch (e) {}
    ASQ.clearSession();
    location.href = 'signin.html';
  };

  // ---- missed day ----
  $('btnAdd').onclick = async () => {
    const date = $('mDate').value, start = $('mStart').value, end = $('mEnd').value;
    if (!date || !start || !end) return alert('Please fill in date, login and logout.');
    try {
      entries.push(await ASQ.add(user, 'entries', { date, start, end, breakMin: Math.max(0, +$('mBreak').value || 0) }));
      weekStart = monday(new Date(date + 'T00:00')); render();
    } catch (e) { fail(e); }
  };
  $('rows').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    if (b.dataset.act === 'edit') return openEntry(b.dataset.id);
    if (!confirm('Delete this entry?')) return;
    try { await ASQ.remove(user, 'entries', b.dataset.id); entries = entries.filter(x => x.id !== b.dataset.id); render(); } catch (x) { fail(x); }
  });

  // ---- edit a logged entry ----
  let editId = null;
  const entryForm = () => ({ start: $('eStart').value, end: $('eEnd').value, breakMin: Math.max(0, Math.round(+$('eBreak').value || 0)) });
  function entryTotal() {
    const v = entryForm();
    $('eTotal').textContent = v.start && v.end ? 'Total: ' + fmt(worked(v)) + (toMin(v.end) < toMin(v.start) ? ' (logout is on the next day)' : '') : '';
  }
  function openEntry(id) {
    const x = entries.find(y => y.id === id); if (!x) return;
    editId = id;
    $('edDate').textContent = new Date(x.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $('eStart').value = x.start; $('eEnd').value = x.end; $('eBreak').value = +x.breakMin || 0;
    entryTotal(); $('edBack').classList.remove('hidden'); $('eStart').focus();
  }
  function closeEntry() { editId = null; $('edBack').classList.add('hidden'); }
  $('edForm').addEventListener('input', entryTotal);
  $('edForm').addEventListener('submit', async e => {
    e.preventDefault();
    const id = editId, patch = entryForm();
    if (!id) return;
    if (!patch.start || !patch.end) return alert('Please fill in login and logout.');
    if (patch.start === patch.end) return alert('Login and logout cannot be the same time.');
    if (worked(patch) <= 0) return alert('The break cannot be as long as the whole working time.');
    $('eSave').disabled = true;
    try {
      await ASQ.update(user, 'entries', id, patch);
      Object.assign(entries.find(x => x.id === id) || {}, patch);
      if (editId === id) closeEntry();
      render();
    } catch (x) { fail(x); } finally { $('eSave').disabled = false; }
  });
  $('eCancel').onclick = closeEntry;
  $('edBack').addEventListener('mousedown', e => { if (e.target.id === 'edBack') closeEntry(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeEntry(); });

  // ---- week navigation ----
  $('prev').onclick = () => { weekStart.setDate(weekStart.getDate() - 7); render(); };
  $('next').onclick = () => { weekStart.setDate(weekStart.getDate() + 7); render(); };
  $('thisWeek').onclick = () => { weekStart = monday(new Date()); render(); };

  function inRange(from, to) {
    const s = ymd(from), e = ymd(to);
    return entries.filter(x => x.date >= s && x.date <= e).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }
  const weekEnd = ws => { const e = new Date(ws); e.setDate(e.getDate() + 6); return e; };
  function statusTag(e) {
    if (toMin(e.start) > toMin(prof.shiftS) + 10) return '<span class="tag late">Late login</span>';
    if (worked(e) < prof.daily * 60 - 15) return '<span class="tag short">Short day</span>';
    return '<span class="tag ok">On time</span>';
  }

  // ---- export ----
  $('export').onclick = () => {
    const rows = [['Name', 'Date', 'Login', 'Logout', 'Break (min)', 'Total hours', 'Tasks done']].concat(
      inRange(weekStart, weekEnd(weekStart)).map(e => [prof.name, e.date, e.start, e.end, e.breakMin, (worked(e) / 60).toFixed(2),
        tasksOn(e.date).map(t => t.text + (t.hours ? ' (' + t.hours + 'h)' : '') + (t.status !== 'Done' ? ' [in progress]' : '')).join('; ')]));
    const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'working-hours-' + ymd(weekStart) + '.csv'; a.click();
  };

  // ---- overview ----
  let ovPeriod = 'week';
  // month list for the period picker: every month that has records, newest first, plus the current one.
  // A period is 'week', 'month' (the current month), 'all' or a chosen month such as '2026-11'.
  const isMonth = p => /^\d{4}-\d{2}$/.test(p);
  const monthName = m => new Date(m + '-01T00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  function fillMonths(sel, dates, p) {
    const cur = ymd(new Date()).slice(0, 7), months = [...new Set([cur, ...dates.map(d => String(d).slice(0, 7)).filter(isMonth)])].sort().reverse();
    sel.innerHTML = '<option value="" disabled>Select month</option>' + months.map(m => `<option value="${m}">${esc(monthName(m))}</option>`).join('');
    sel.value = p === 'month' ? cur : isMonth(p) ? p : '';
    sel.classList.toggle('on', isMonth(p));
  }
  const pickedMonth = sel => sel.value === ymd(new Date()).slice(0, 7) ? 'month' : sel.value;
  function ovRange() {
    const now = new Date();
    if (ovPeriod === 'week') return [weekStart, weekEnd(weekStart), 'Week of ' + weekStart.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })];
    if (ovPeriod === 'month') return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 0), now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })];
    if (isMonth(ovPeriod)) { const [y, m] = ovPeriod.split('-').map(Number); return [new Date(y, m - 1, 1), new Date(y, m, 0), monthName(ovPeriod)]; }
    return [new Date(2000, 0, 1), new Date(2100, 0, 1), 'All records'];
  }
  function renderOverview() {
    const [from, to, label] = ovRange(), list = inRange(from, to);
    $('ovTitle').textContent = 'Working hours – ' + label;
    $('ovWho').textContent = (prof.name || loginName) + (prof.desig ? ' · ' + prof.desig : '') + (prof.dept ? ' · ' + prof.dept : '');
    let total = 0, late = 0, short = 0; const days = new Set();
    const tb = $('ovRows'); tb.innerHTML = list.length ? '' : '<tr><td colspan="7" class="empty">No records for this period.</td></tr>';
    list.forEach(e => {
      const w = worked(e); total += w; days.add(e.date);
      const tag = statusTag(e); if (tag.includes('late')) late++; else if (tag.includes('short')) short++;
      const dl = new Date(e.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      tb.insertAdjacentHTML('beforeend', `<tr><td>${esc(dl)}</td><td>${t12(e.start)}</td><td>${t12(e.end)}</td><td class="num">${+e.breakMin || 0}m</td><td class="num">${fmt(w)}</td><td>${tag}</td><td class="tasks-cell">${esc(tasksOn(e.date).map(t => t.text).join(', ')) || '—'}</td></tr>`);
    });
    const s = ymd(from), en = ymd(to);
    $('ovDays').textContent = days.size;
    $('ovTotal').textContent = fmt(total); $('ovFoot').textContent = fmt(total);
    $('ovAvg').textContent = fmt(days.size ? total / days.size : 0);
    $('ovLate').textContent = late; $('ovShort').textContent = short;
    $('ovTasks').textContent = tasks.filter(t => t.date >= s && t.date <= en && t.status === 'Done').length;
    document.querySelectorAll('.ov-tabs button').forEach(b => b.classList.toggle('on', b.dataset.p === ovPeriod));
    fillMonths($('ovMonth'), entries.concat(tasks).map(x => x.date), ovPeriod);
  }
  $('btnOverview').onclick = () => { ovPeriod = 'week'; renderOverview(); $('ovBack').classList.remove('hidden'); $('ovClose').focus(); };
  $('ovClose').onclick = () => $('ovBack').classList.add('hidden');
  $('ovBack').addEventListener('click', e => { if (e.target.id === 'ovBack') $('ovBack').classList.add('hidden'); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') $('ovBack').classList.add('hidden'); });
  document.querySelectorAll('.ov-tabs button').forEach(b => b.onclick = () => { ovPeriod = b.dataset.p; renderOverview(); });
  $('ovMonth').onchange = () => { ovPeriod = pickedMonth($('ovMonth')); renderOverview(); };
  $('ovPrint').onclick = () => window.print();

  // ---- render ----
  function render() {
    const we = weekEnd(weekStart), o = { month: 'short', day: 'numeric' };
    $('weekLabel').textContent = weekStart.toLocaleDateString(undefined, o) + ' – ' + we.toLocaleDateString(undefined, { ...o, year: 'numeric' });
    const list = inRange(weekStart, we), tb = $('rows');
    let wk = 0;
    tb.innerHTML = list.length ? '' : '<tr><td colspan="8" class="empty">No logins recorded this week.</td></tr>';
    list.forEach(e => {
      const w = worked(e); wk += w;
      const dl = new Date(e.date + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
      tb.insertAdjacentHTML('beforeend', `<tr><td>${esc(dl)}</td><td>${t12(e.start)}</td><td>${t12(e.end)}</td><td class="num">${+e.breakMin || 0}m</td><td class="num">${fmt(w)}</td><td>${statusTag(e)}</td><td class="tasks-cell">${esc(tasksOn(e.date).map(t => t.text).join(', ')) || '—'}</td><td><button class="ghost edit" title="Edit login, logout and break" data-act="edit" data-id="${esc(e.id)}">Edit</button> <button class="x" title="Delete" data-act="del" data-id="${esc(e.id)}">×</button></td></tr>`);
    });
    $('wTotal').textContent = fmt(wk);
    renderTasks();

    const now = new Date(), todayStr = ymd(now), lm = liveMin();
    const todays = entries.filter(e => e.date === todayStr).sort((a, b) => a.start.localeCompare(b.start));
    const tMin = lm + todays.reduce((s, e) => s + worked(e), 0);
    const cw = monday(now), wMin = lm + inRange(cw, weekEnd(cw)).reduce((s, e) => s + worked(e), 0);
    const monthList = inRange(new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 0));
    const mMin = lm + monthList.reduce((s, e) => s + worked(e), 0);
    const days = new Set(monthList.map(e => e.date)); if (live) days.add(todayStr);
    const target = prof.weekly * 60;
    $('sWeek').textContent = fmt(wMin);
    $('pWeek').style.width = Math.min(100, wMin / target * 100) + '%';
    $('sMonth').textContent = fmt(mMin);
    $('sDays').textContent = days.size;
    $('sOT').textContent = fmt(wMin - target);

    $('tIn').textContent = live ? t12(hm(new Date(live.start))) : (todays.length ? t12(todays[0].start) : '—');
    $('tOut').textContent = live ? '—' : (todays.length ? t12(todays[todays.length - 1].end) : '—');
    $('tTotal').textContent = fmt(tMin);
    const pct = Math.min(100, Math.round(tMin / (prof.daily * 60) * 100));
    $('pShiftBar').style.width = pct + '%'; $('shiftPct').textContent = pct + '%';
    $('shiftNote').textContent = 'Shift progress (' + prof.daily + 'h day)';

    const st = $('status');
    $('btnIn').disabled = !!live; $('btnOut').disabled = !live; $('btnBreak').disabled = !live;
    if (live) {
      st.className = 'status ' + (live.breakStart ? 'brk' : 'on');
      st.textContent = live.breakStart ? 'On break' : 'Working';
      $('btnBreak').textContent = live.breakStart ? 'End break' : 'Start break';
    } else {
      st.className = 'status'; st.textContent = 'Not working';
      $('btnBreak').textContent = 'Start break';
    }
    tick();
  }
  function tick() {
    const s = Math.floor(liveMin() * 60);
    $('timer').textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
  }
  setInterval(() => { if (live) tick(); }, 1000);
  setInterval(() => { if (live) render(); }, 30000);
  // refresh holiday decisions made by the admin
  setInterval(async () => { if (document.querySelector('.note-in:focus')) return; try { holidays = await loadHolidays(); renderHolidays(); } catch (e) {} }, 60000);

  showProfile(); render(); renderHolidays(); asqShowPublicHolidays();
  $('loading').remove();
  if (!saved) $('btnEdit').click();   // first visit: ask for details
})();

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

  const statusClass = s => s === 'Approved' ? 'ok' : s === 'Not approved' ? 'short' : 'pend';

  // ---- day-by-day attendance ----
  const addDays = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return ymd(x); };
  const eachDay = (s, e) => { const out = []; for (let d = s; d <= e; d = addDays(d, 1)) out.push(d); return out; };
  const todayStr = () => ymd(new Date());
  const isSunday = d => new Date(d + 'T00:00').getDay() === 0;
  // attendance is counted from the first day anyone used the portal
  let portalStart = todayStr();
  const holidaysOf = (emp, status) => holidays.filter(h => h.username === emp.username && (!status || h.status === status));
  const holidayOn = (emp, d, status = 'Approved') => holidaysOf(emp, status).find(h => h.from <= d && h.to >= d);
  function dayInfo(emp, d) {
    const list = emp.entries.filter(x => x.date === d).sort((a, b) => a.start.localeCompare(b.start));
    if (list.length) return { kind: 'worked', list, mins: list.reduce((n, x) => n + worked(x), 0) };
    const today = todayStr(), pub = asqPublicHoliday(d);
    if (pub && !(d === today && emp.live)) return { kind: 'public', pub };   // never absent, never counted as leave
    const hol = holidayOn(emp, d);
    if (hol && !isSunday(d)) return { kind: 'holiday', hol };   // a Sunday inside a leave is still the weekly off
    if (d > today) return { kind: 'future' };
    if (isSunday(d)) return { kind: 'off' };
    if (d === today) return { kind: emp.live ? 'working' : 'today' };
    if (d < portalStart) return { kind: 'before' };
    return { kind: 'absent', pending: holidayOn(emp, d, 'Pending') };
  }
  const DAYTAG = {
    worked: i => `<span class="tag ok">${fmt(i.mins)}</span>`,
    holiday: i => `<span class="tag hol" title="${esc(i.hol.type)}">Holiday</span>`,
    public: i => `<span class="tag pub" title="Public holiday">${esc(i.pub.name)}</span>`,
    absent: i => `<span class="tag abs"${i.pending ? ' title="Leave request pending"' : ''}>Absent${i.pending ? '*' : ''}</span>`,
    off: () => '<span class="tag off">Off</span>',
    future: () => '<span class="tag fut">—</span>',
    before: () => '<span class="tag fut">—</span>',
    today: () => '<span class="tag fut">Today</span>',
    working: () => '<span class="tag ok">Working</span>'
  };

  $('who').textContent = me.name;
  $('today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  if (ASQ.mode === 'local') $('modeNote').classList.remove('hidden');
  $('btnLogout').onclick = async () => { if (ASQ.mode === 'demo') { location.href = 'admin-overview.html'; return; } try { await ASQ.signOut(); } catch (e) {} ASQ.clearSession(); location.href = 'signin.html'; };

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
    const firsts = team.flatMap(e => e.entries.map(x => x.date)).concat(holidays.map(h => h.from)).sort();
    portalStart = firsts.length && firsts[0] < todayStr() ? firsts[0] : todayStr();
  }

  // ---- periods ----
  let period = ASQ.mode === 'demo' ? 'month' : 'week';   // demo opens on the whole month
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
  const recordDates = () => team.flatMap(e => e.entries.concat(e.tasks).map(x => x.date));
  function range(p) {
    const now = new Date();
    if (p === 'week') { const s = monday(now), e = new Date(s); e.setDate(e.getDate() + 6); return [ymd(s), ymd(e), 'Week of ' + s.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })]; }
    if (p === 'month') return [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)), now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })];
    if (isMonth(p)) { const [y, m] = p.split('-').map(Number); return [p + '-01', ymd(new Date(y, m, 0)), monthName(p)]; }
    return [portalStart, todayStr(), 'All records'];
  }
  function stats(emp, p) {
    const [s, e] = range(p);
    const list = emp.entries.filter(x => x.date >= s && x.date <= e).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    let total = 0, late = 0, short = 0; const days = new Set();
    list.forEach(x => { total += worked(x); days.add(x.date); const st = statusOf(x, emp.profile); if (st === 'late') late++; else if (st === 'short') short++; });
    const tasksDone = emp.tasks.filter(t => t.date >= s && t.date <= e && t.status === 'Done').length;
    let hol = 0, absent = 0;
    eachDay(s, e).forEach(d => { const k = dayInfo(emp, d).kind; if (k === 'holiday') hol++; else if (k === 'absent') absent++; });
    return { list, total, late, short, days: days.size, tasksDone, hol, absent };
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
        <td class="num">${st.tasksDone}</td><td class="num">${st.hol}</td><td class="num">${st.absent ? `<span class="tag abs">${st.absent}</span>` : '0'}</td>
        <td><button class="ghost small" data-view="${esc(emp.username)}">View</button></td></tr>`);
    });
    $('teamTotal').textContent = fmt(teamTotal);
    document.querySelectorAll('#teamTabs button').forEach(b => b.classList.toggle('on', b.dataset.p === period));
    fillMonths($('teamMonth'), recordDates(), period);

    $('sEmp').textContent = team.length;
    $('sNow').textContent = team.filter(e => e.live).length;
    $('sWeek').textContent = fmt(team.reduce((n, e) => n + stats(e, 'week').total, 0));
    $('sPend').textContent = holidays.filter(h => h.status === 'Pending').length;
  }
  document.querySelectorAll('#teamTabs button').forEach(b => b.onclick = () => { period = b.dataset.p; renderTeam(); });
  $('teamMonth').onchange = () => { period = pickedMonth($('teamMonth')); renderTeam(); };
  $('btnRefresh').onclick = async () => { try { await loadAll(); renderTeam(); renderAttendance(); renderHolidays(); } catch (e) { fail(e); } };
  $('btnTeamCsv').onclick = () => {
    const [s] = range(period);
    const rows = [['Employee', 'Username', 'Designation', 'Department', 'Days', 'Total hours', 'Avg hours/day', 'Late logins', 'Short days', 'Tasks done', 'Holiday days', 'Absent days']];
    team.forEach(emp => { const st = stats(emp, period); rows.push([emp.profile.name || emp.name, emp.username, emp.profile.desig || '', emp.profile.dept || '', st.days, (st.total / 60).toFixed(2), (st.days ? st.total / st.days / 60 : 0).toFixed(2), st.late, st.short, st.tasksDone, st.hol, st.absent]); });
    const csv = rows.map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'team-hours-' + (isMonth(period) ? 'month' : period) + '-' + s + '.csv'; a.click();
  };

  // ---- employee detail ----
  let viewEmp = null, viewPeriod = 'week';
  function renderDetail() {
    const emp = viewEmp, st = stats(emp, viewPeriod), [s, e, label] = range(viewPeriod), p = emp.profile;
    $('ovTitle').textContent = (p.name || emp.name) + ' – ' + label;
    $('ovWho').textContent = [p.desig, p.dept, p.email, p.phone].filter(Boolean).join(' · ') || emp.username;
    const tb = $('ovRows'); tb.innerHTML = '';
    eachDay(s, e).reverse().forEach(d => {
      const info = dayInfo(emp, d);
      if (info.kind === 'before') return;
      const dl = new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      if (info.kind === 'worked') {
        const tasks = emp.tasks.filter(t => t.date === d).map(t => t.text).join(', ');
        info.list.forEach((x, i) => tb.insertAdjacentHTML('beforeend', `<tr><td>${i ? '' : esc(dl)}</td><td>${i ? '' : '<span class="tag ok">Worked</span>'}</td><td>${t12(x.start)}</td><td>${t12(x.end)}</td><td class="num">${+x.breakMin || 0}m</td><td class="num">${fmt(worked(x))}</td><td>${TAG[statusOf(x, p)]}</td><td class="tasks-cell">${i ? '' : (esc(tasks) || '—')}</td></tr>`));
      } else {
        const what = { public: 'Public holiday', holiday: 'Holiday', absent: 'Absent', off: 'Weekly off', future: 'Upcoming', today: 'Not signed in yet', working: 'Working now' }[info.kind];
        const cls = { public: 'pub', holiday: 'hol', absent: 'abs', off: 'off', future: 'fut', today: 'fut', working: 'ok' }[info.kind];
        const note = info.kind === 'public' ? esc(info.pub.name) : info.kind === 'holiday' ? esc(info.hol.type) + (info.hol.reason ? ' – ' + esc(info.hol.reason) : '') : info.kind === 'absent' && info.pending ? 'Leave request pending' : '';
        tb.insertAdjacentHTML('beforeend', `<tr><td>${esc(dl)}</td><td><span class="tag ${cls}">${what}</span></td><td>—</td><td>—</td><td class="num">—</td><td class="num">—</td><td></td><td class="tasks-cell">${note}</td></tr>`);
      }
    });
    if (!tb.children.length) tb.innerHTML = '<tr><td colspan="8" class="empty">No records for this period.</td></tr>';
    $('ovDays').textContent = st.days; $('ovTotal').textContent = fmt(st.total); $('ovFoot').textContent = fmt(st.total);
    $('ovAvg').textContent = fmt(st.days ? st.total / st.days : 0); $('ovLate').textContent = st.late; $('ovShort').textContent = st.short; $('ovTasks').textContent = st.tasksDone;
    $('ovAbsent').textContent = st.absent; $('ovHol').textContent = st.hol;

    // holidays taken (all requests that touch this period)
    const hl = holidaysOf(emp).filter(h => viewPeriod === 'all' || (h.to >= s && h.from <= e)).sort((a, b) => b.from.localeCompare(a.from)), hb = $('ovHolRows');
    hb.innerHTML = hl.length ? '' : '<tr><td colspan="6" class="empty">No holiday requests in this period.</td></tr>';
    hl.forEach(h => hb.insertAdjacentHTML('beforeend', `<tr><td>${esc(dshort(h.from))}${h.to !== h.from ? ' – ' + esc(dshort(h.to)) : ''}</td><td class="num">${asqLeaveDays(h.from, h.to)}</td><td>${esc(h.type)}</td><td class="tasks-cell">${esc(h.reason)}</td><td><span class="tag ${statusClass(h.status)}">${esc(h.status)}</span></td><td class="tasks-cell">${esc(h.adminNote) || '—'}</td></tr>`));
    document.querySelectorAll('#ovTabs button').forEach(b => b.classList.toggle('on', b.dataset.p === viewPeriod));
    fillMonths($('ovMonth'), recordDates(), viewPeriod);
  }
  $('teamRows').addEventListener('click', e => {
    const b = e.target.closest('button[data-view]'); if (!b) return;
    viewEmp = team.find(x => x.username === b.dataset.view); viewPeriod = period;
    renderDetail(); $('ovBack').classList.remove('hidden'); $('ovClose').focus();
  });
  document.querySelectorAll('#ovTabs button').forEach(b => b.onclick = () => { viewPeriod = b.dataset.p; renderDetail(); });
  $('ovMonth').onchange = () => { viewPeriod = pickedMonth($('ovMonth')); renderDetail(); };
  $('ovClose').onclick = () => $('ovBack').classList.add('hidden');
  $('ovPrint').onclick = () => window.print();

  // ---- weekly attendance grid (all employees) ----
  let attStart = ASQ.mode === 'demo' ? '2026-11-23' : ymd(monday(new Date()));   // demo opens on the 3-day split week
  function renderAttendance() {
    const days = eachDay(attStart, addDays(attStart, 6));
    const f = d => new Date(d + 'T00:00');
    $('attLabel').textContent = f(days[0]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' – ' + f(days[6]).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    $('attHead').innerHTML = '<tr><th>Employee</th>' + days.map(d => `<th>${f(d).toLocaleDateString(undefined, { weekday: 'short' })}<small>${f(d).getDate()} ${f(d).toLocaleDateString(undefined, { month: 'short' })}</small></th>`).join('') + '<th>Worked</th><th>Absent</th></tr>';
    const tb = $('attRows'); tb.innerHTML = '';
    team.forEach(emp => {
      let w = 0, a = 0;
      const cells = days.map(d => { const i = dayInfo(emp, d); if (i.kind === 'worked') w++; if (i.kind === 'absent') a++; return `<td>${DAYTAG[i.kind](i)}</td>`; }).join('');
      tb.insertAdjacentHTML('beforeend', `<tr><td><div class="emp-name">${esc(emp.profile.name || emp.name)}</div></td>${cells}<td>${w}</td><td>${a ? `<span class="tag abs">${a}</span>` : '0'}</td></tr>`);
    });
  }
  $('attPrev').onclick = () => { attStart = addDays(attStart, -7); renderAttendance(); };
  $('attNext').onclick = () => { attStart = addDays(attStart, 7); renderAttendance(); };
  $('attThis').onclick = () => { attStart = ymd(monday(new Date())); renderAttendance(); };

  // ---- holiday approvals ----
  let hlFilter = 'Pending';
  const selected = new Set();
  function renderHolidays() {
    const list = holidays.filter(h => hlFilter === 'all' || h.status === hlFilter).sort((a, b) => {
      if ((a.status === 'Pending') !== (b.status === 'Pending')) return a.status === 'Pending' ? -1 : 1;
      return a.from.localeCompare(b.from);
    });
    // forget selections that are no longer pending
    [...selected].forEach(id => { const h = holidays.find(x => x.id === id); if (!h || h.status !== 'Pending') selected.delete(id); });
    const tb = $('hlRows');
    tb.innerHTML = list.length ? '' : `<tr><td colspan="9" class="empty">${hlFilter === 'Pending' ? 'No pending holiday requests.' : 'No holiday requests yet.'}</td></tr>`;
    list.forEach(h => {
      const pending = h.status === 'Pending', on = selected.has(h.id);
      tb.insertAdjacentHTML('beforeend', `<tr class="${on ? 'sel' : ''}">
        <td class="cbx">${pending ? `<input type="checkbox" data-pick="${esc(h.id)}" ${on ? 'checked' : ''} aria-label="Select ${esc(h.name)}'s request">` : ''}</td>
        <td><div class="emp-name">${esc(h.name)}</div><div class="emp-sub">${esc(h.username)}</div></td>
        <td>${esc(dshort(h.from))}${h.to !== h.from ? ' – ' + esc(dshort(h.to)) : ''}</td><td class="num">${asqLeaveDays(h.from, h.to)}</td><td>${esc(h.type)}</td>
        <td class="tasks-cell">${esc(h.reason)}</td><td><span class="tag ${statusClass(h.status)}">${esc(h.status)}</span></td>
        <td>${pending ? `<input class="note-in" data-note="${esc(h.id)}" placeholder="Optional note">` : `<span class="tasks-cell">${esc(h.adminNote) || '—'}</span>`}</td>
        <td><div class="act">${pending
          ? `<button class="small approve" data-id="${esc(h.id)}" data-s="Approved">Approve</button><button class="small reject" data-id="${esc(h.id)}" data-s="Not approved">Not approve</button>`
          : `<button class="ghost small" data-id="${esc(h.id)}" data-s="Pending" title="Move back to pending">Undo</button>`}</div></td></tr>`);
    });
    const pendingCount = holidays.filter(h => h.status === 'Pending').length;
    $('hlCount').textContent = list.length ? `Showing ${list.length} request${list.length > 1 ? 's' : ''}${list.length > 4 ? ' – scroll to see all' : ''}` : '';
    $('bulkBar').classList.toggle('hidden', pendingCount === 0);
    updateBulk();
    document.querySelectorAll('#hlTabs button').forEach(b => b.classList.toggle('on', b.dataset.f === hlFilter));
  }
  function updateBulk() {
    const pending = holidays.filter(h => h.status === 'Pending');
    $('bulkCount').textContent = selected.size + ' selected';
    $('bulkApprove').disabled = $('bulkReject').disabled = selected.size === 0;
    $('hlAll').checked = pending.length > 0 && pending.every(h => selected.has(h.id));
    $('hlAll').indeterminate = selected.size > 0 && !$('hlAll').checked;
  }
  document.querySelectorAll('#hlTabs button').forEach(b => b.onclick = () => { hlFilter = b.dataset.f; renderHolidays(); });
  $('hlRows').addEventListener('change', e => {
    const c = e.target.closest('input[data-pick]'); if (!c) return;
    c.checked ? selected.add(c.dataset.pick) : selected.delete(c.dataset.pick);
    c.closest('tr').classList.toggle('sel', c.checked); updateBulk();
  });
  $('hlAll').onchange = () => {
    holidays.filter(h => h.status === 'Pending').forEach(h => $('hlAll').checked ? selected.add(h.id) : selected.delete(h.id));
    renderHolidays();
  };
  async function decide(ids, status, note) {
    const at = Date.now(), done = [];
    await Promise.all(ids.map(async id => {
      const h = holidays.find(x => x.id === id); if (!h) return;
      const patch = { status, adminNote: status === 'Pending' ? '' : note, decidedBy: me.name, decidedAt: at };
      await ASQ.updateHoliday(id, patch); Object.assign(h, patch); done.push(id);
    }));
    return done;
  }
  async function bulk(status) {
    const ids = [...selected];
    if (!ids.length) return;
    const word = status === 'Approved' ? 'Approve' : 'Not approve';
    if (!confirm(`${word} ${ids.length} holiday request${ids.length > 1 ? 's' : ''}?`)) return;
    $('bulkApprove').disabled = $('bulkReject').disabled = true;
    try { await decide(ids, status, $('bulkNote').value.trim()); }
    catch (x) { fail(x); }
    selected.clear(); $('bulkNote').value = '';
    renderHolidays(); renderTeam(); renderAttendance();
  }
  $('bulkApprove').onclick = () => bulk('Approved');
  $('bulkReject').onclick = () => bulk('Not approved');
  $('hlRows').addEventListener('click', async e => {
    const b = e.target.closest('button[data-id]'); if (!b) return;
    const id = b.dataset.id, noteEl = document.querySelector(`[data-note="${CSS.escape(id)}"]`);
    try { await decide([id], b.dataset.s, noteEl ? noteEl.value.trim() : ''); selected.delete(id); renderHolidays(); renderTeam(); renderAttendance(); } catch (x) { fail(x); }
  });

  // ---- documents ----
  // Firebase connected: saved in the Firestore collection "adminDocs" (only the admin account can read it).
  // Test mode: saved in this browser only (IndexedDB).
  const ONLINE = ASQ.mode === 'firebase' || ASQ.mode === 'demo';
  const MAX_BYTES = 700 * 1024;               // Firestore allows ~1 MB per record; files are stored as text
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
  const localDocs = async () => ((await tx('readonly', s => s.getAll())) || []).filter(d => d.owner === me.username);
  const blobToDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const dataUrlToBlob = url => fetch(url).then(r => r.blob());

  // shrink photos until they fit
  async function shrinkImage(file) {
    if (file.size <= MAX_BYTES && file.type === 'image/jpeg') return file;
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
    let w = img.naturalWidth, h = img.naturalHeight, scale = Math.min(1, 2000 / Math.max(w, h)), q = 0.85, out = file;
    for (let i = 0; i < 8; i++) {
      const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      out = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
      if (out.size <= MAX_BYTES) break;
      if (q > 0.6) q -= 0.1; else scale *= 0.8;
    }
    URL.revokeObjectURL(img.src);
    return out;
  }

  let docs = [];
  const urls = [];
  async function loadDocs() {
    if (ONLINE) {
      docs = (await ASQ.listAdminDocs()).map(d => ({ ...d, blobPromise: null }));
    } else {
      docs = (await localDocs()).map(d => ({ ...d }));
    }
    docs.sort((a, b) => b.added - a.added);
  }
  async function blobOf(d) { return d.blob || (d.blob = await dataUrlToBlob(d.data)); }

  async function renderDocs() {
    urls.splice(0).forEach(u => URL.revokeObjectURL(u));
    const box = $('docList');
    const n = docs.length;
    $('docCount').textContent = n ? n + ' document' + (n > 1 ? 's' : '') + ' saved' : '';
    $('docSummary').textContent = n ? `${n} document${n > 1 ? 's' : ''} saved securely.` : 'No documents saved yet.';
    $('docToggle').classList.toggle('hidden', !n);
    if (!n) { box.classList.add('hidden'); $('docToggle').textContent = 'Show saved documents'; }
    box.innerHTML = '';
    for (const d of docs) {
      const url = URL.createObjectURL(await blobOf(d)); urls.push(url);
      const side = /front/i.test(d.type) ? 'Front' : /back/i.test(d.type) ? 'Back' : '';
      const kind = d.mime === 'application/pdf' ? 'PDF' : 'IMG';
      box.insertAdjacentHTML('beforeend', `<div class="doc-row">
        <div class="doc-top"><div class="doc-ico" aria-hidden="true">${kind}</div>
        <div class="doc-info"><b title="${esc(d.label)}">${esc(d.label)}</b>
          <span class="muted">${side ? `<span class="side" style="margin:0 6px 0 0">${side}</span>` : ''}${(d.size / 1024).toFixed(0)} KB · ${new Date(d.added).toLocaleDateString()}</span></div></div>
        <div class="act"><button class="ghost small" data-doc="view" data-id="${esc(d.id)}">View</button>
          <a class="btn ghost small" href="${url}" download="${esc(d.fileName)}">Download</a>
          <button class="small reject" data-doc="del" data-id="${esc(d.id)}">Delete</button></div>
      </div>`);
    }
  }

  async function saveDoc(file, type, label, added) {
    if (ONLINE) {
      let f = file;
      if (f.type.startsWith('image/')) f = await shrinkImage(f);
      if (f.size > MAX_BYTES) throw new Error('too-big');
      const name = f === file ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg';
      await ASQ.addAdminDoc({ owner: me.username, type, label, fileName: name, mime: f.type, size: f.size, added: added || Date.now(), data: await blobToDataUrl(f) });
    } else {
      if (file.size > 10 * 1024 * 1024) throw new Error('too-big');
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await tx('readwrite', s => s.put({ id, owner: me.username, type, label, fileName: file.name, mime: file.type, size: file.size, added: added || Date.now(), blob: file }));
    }
  }

  $('btnDoc').onclick = async () => {
    const f = $('dFile').files[0];
    if (!f) return alert('Please choose a file.');
    if (!(f.type.startsWith('image/') || f.type === 'application/pdf')) return alert('Please choose an image or a PDF.');
    const type = $('dType').value, label = $('dName').value.trim() || type;
    $('btnDoc').disabled = true; $('btnDoc').textContent = 'Saving...';
    try {
      await saveDoc(f, type, label);
      $('dFile').value = ''; $('dName').value = ''; await loadDocs(); await renderDocs();
      $('docSaved').textContent = '✓ "' + label + '" saved securely.';
      $('docSaved').classList.remove('hidden');
      clearTimeout(window.__savedT); window.__savedT = setTimeout(() => $('docSaved').classList.add('hidden'), 6000);
    } catch (e) {
      if (e.message === 'too-big') alert(ONLINE ? 'This PDF is larger than 700 KB. Please compress it (for example with an online PDF compressor) and try again.' : 'The file is larger than 10 MB.');
      else fail(e);
    } finally { $('btnDoc').disabled = false; $('btnDoc').textContent = 'Save document'; }
  };
  $('docList').addEventListener('click', async e => {
    const b = e.target.closest('button[data-doc]'); if (!b) return;
    const d = docs.find(x => String(x.id) === b.dataset.id); if (!d) return;
    if (b.dataset.doc === 'del') {
      if (!confirm('Delete "' + d.label + '"? This cannot be undone.')) return;
      try { ONLINE ? await ASQ.removeAdminDoc(d.id) : await tx('readwrite', s => s.delete(d.id)); await loadDocs(); await renderDocs(); } catch (x) { fail(x); }
    } else {
      const url = URL.createObjectURL(await blobOf(d)); urls.push(url);
      $('docTitle').textContent = d.label;
      $('docView').innerHTML = d.mime.startsWith('image/') ? `<img src="${url}" alt="${esc(d.label)}">` : `<iframe src="${url}" title="${esc(d.label)}"></iframe>`;
      $('docBack').classList.remove('hidden');
    }
  });
  $('docClose').onclick = () => { $('docBack').classList.add('hidden'); $('docView').innerHTML = ''; };
  $('docToggle').onclick = () => {
    const show = $('docList').classList.toggle('hidden') === false;
    $('docToggle').textContent = show ? 'Hide saved documents' : 'Show saved documents';
  };

  // wording + moving documents saved earlier in this browser
  // no message when stored in Firebase; a short note only in test/demo mode
  if (ASQ.mode === 'firebase') $('docNotice').classList.add('hidden');
  else $('docNotice').textContent = ASQ.mode === 'demo' ? 'Demo mode: documents you add here are only kept until you close this page.'
    : 'Test mode: saved only in this browser on this computer. Clearing browser data deletes them, so keep the originals.';
  async function offerMove() {
    if (!ONLINE) return;
    let old = [];
    try { old = await localDocs(); } catch (e) { return; }
    if (!old.length) return;
    const bar = $('docMove');
    bar.innerHTML = `${old.length} document${old.length > 1 ? 's are' : ' is'} still saved only in this browser. <button class="primary small" id="btnMove">Move to secure storage</button>`;
    bar.classList.remove('hidden');
    $('btnMove').onclick = async () => {
      $('btnMove').disabled = true; $('btnMove').textContent = 'Moving...';
      const failed = [];
      for (const d of old) {
        try { await saveDoc(new File([d.blob], d.fileName, { type: d.mime }), d.type, d.label, d.added); await tx('readwrite', s => s.delete(d.id)); }
        catch (x) { console.error(x); failed.push(d.label); }
      }
      await loadDocs(); await renderDocs();
      if (failed.length) { bar.textContent = 'Could not move: ' + failed.join(', ') + ' (too large). Please upload a smaller copy.'; }
      else bar.classList.add('hidden');
    };
  }

  // close windows with Esc / outside click
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('ovBack').classList.add('hidden'); $('docClose').click(); } });
  ['ovBack', 'docBack'].forEach(id => $(id).addEventListener('click', e => { if (e.target.id === id) id === 'docBack' ? $('docClose').click() : $('ovBack').classList.add('hidden'); }));

  // ---- start ----
  try { await loadAll(); } catch (e) { console.error(e); $('loading').textContent = 'Could not load team data. Check your internet connection and refresh.'; return; }
  renderTeam(); renderAttendance(); renderHolidays(); asqShowPublicHolidays();
  try { await loadDocs(); await renderDocs(); } catch (e) { console.error(e); $('docList').innerHTML = '<p class="muted">Could not load documents. Refresh to try again.</p>'; }
  offerMove();
  $('loading').remove();
  setInterval(async () => { try { await loadAll(); renderTeam(); renderAttendance(); if (!document.querySelector('.note-in:focus')) renderHolidays(); } catch (e) {} }, 60000);
})();

// ===== Training page =====
(async function () {
  const $ = id => document.getElementById(id);
  const me = await ASQ.ready();
  if (!me) { location.replace('signin.html'); return; }
  const user = me.username, LIVE = 'asq_live_' + user, demo = ASQ.mode === 'demo', isAdmin = me.role === 'Admin';
  $('who').textContent = me.name;
  if (isAdmin) { $('navAdmin').classList.remove('hidden'); $('portalLabel').textContent = 'Admin portal'; }

  // ---- logout: records the working time first, the same as on the Working hours page ----
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const getLive = () => { try { return JSON.parse(localStorage.getItem(LIVE)); } catch (e) { return null; } };
  async function endSession() {
    const l = getLive(); if (!l) return;
    if (l.breakStart) l.breakMin += (Date.now() - l.breakStart) / 60000;
    const s = new Date(l.start), e = new Date();
    await ASQ.add(user, 'entries', { date: ymd(s), start: hm(s), end: hm(e), breakMin: Math.round(l.breakMin) });
    localStorage.removeItem(LIVE);
    await ASQ.setLive(user, null).catch(console.error);
  }
  $('btnLogout').onclick = async () => {
    if (demo) { location.href = 'working-hours.html'; return; }
    if (getLive() && !confirm('Log out and record your logout time now?')) return;
    try { await endSession(); } catch (e) { console.error(e); alert('Could not save. Check your internet connection and try again.'); return; }
    try { await ASQ.signOut(); } catch (e) {}
    ASQ.clearSession();
    location.href = 'signin.html';
  };

  // ---- training list and records ----
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dshort = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const fail = e => { console.error(e); alert('Could not save. Check your internet connection and try again.'); };
  const STATUSES = ['Not started', 'In progress', 'Completed'], MAX = 700 * 1024;
  const people = ASQ_USERS.filter(u => u.role !== 'Admin');
  let items = [], records = {};   // records: username -> { itemId: { id, item, status, date } }

  const byItem = list => Object.fromEntries(list.map(r => [r.item, r]));
  async function loadAll() {
    items = (await ASQ.listTraining()).sort((a, b) => a.added - b.added);
    const who = isAdmin ? people.map(p => p.username) : [user];
    const lists = await Promise.all(who.map(u => ASQ.list(u, 'training')));
    records = Object.fromEntries(who.map((u, i) => [u, byItem(lists[i])]));
  }

  const isWeb = u => /^https?:\/\//i.test(u);
  const nameOf = un => (ASQ_USERS.find(u => u.username === un) || {}).name || '—';
  const canDelete = i => isAdmin || i.by === user;   // the same rule is enforced in firestore.rules
  const titleCell = i => i.kind === 'task'
    ? `<b>${esc(i.title)}</b>${i.note ? `<div class="muted">${esc(i.note)}</div>` : ''}`
    : i.kind === 'link' && isWeb(i.url)
    ? `<a class="tr-link" href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a>`
    : `<button class="tr-link" data-act="file" data-id="${esc(i.id)}">${esc(i.title)}</button>`;
  const kindName = i => ({ link: 'Course link', doc: 'Document', task: 'Task' })[i.kind];

  function render() {
    const mine = records[user] || {};
    $('itemHead').innerHTML = '<tr><th>Title</th><th>Type</th><th>Added by</th>' + (isAdmin ? '' : '<th>My status</th><th>Completed on</th>') + '<th></th></tr>';
    $('itemRows').innerHTML = items.length ? '' : `<tr><td colspan="6" class="empty">No training has been added yet.</td></tr>`;
    items.forEach(i => {
      const r = mine[i.id], st = r ? r.status : STATUSES[0];
      $('itemRows').insertAdjacentHTML('beforeend', `<tr><td class="item">${titleCell(i)}</td><td>${kindName(i)}</td><td>${esc(nameOf(i.by))}</td>` + (isAdmin ? ''
        : `<td><select data-id="${esc(i.id)}" aria-label="My status for ${esc(i.title)}">${STATUSES.map(s => `<option${s === st ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
           <td>${st === 'Completed' ? esc(dshort(r.date)) : '—'}</td>`)
        + `<td class="num">${canDelete(i) ? `<button class="small reject" data-act="del" data-id="${esc(i.id)}">Delete</button>` : ''}</td></tr>`);
    });
    if (!isAdmin) {
      $('summary').textContent = items.length ? items.filter(i => mine[i.id] && mine[i.id].status === 'Completed').length + ' of ' + items.length + ' completed' : '';
      return;
    }
    $('recCard').classList.toggle('hidden', !items.length);
    $('recHead').innerHTML = '<tr><th>Employee</th><th>Completed</th>' + items.map(i => `<th>${esc(i.title)}</th>`).join('') + '</tr>';
    $('recRows').innerHTML = people.map(p => {
      const rec = records[p.username] || {};
      return `<tr><td><b>${esc(p.name)}</b></td><td>${items.filter(i => rec[i.id] && rec[i.id].status === 'Completed').length} of ${items.length}</td>` + items.map(i => {
        const r = rec[i.id];
        if (!r || r.status === STATUSES[0]) return '<td class="muted">Not started</td>';
        return r.status === 'Completed' ? `<td><span class="tag ok">Completed</span> ${esc(dshort(r.date))}</td>` : '<td><span class="tag prog">In progress</span></td>';
      }).join('') + '</tr>';
    }).join('');
  }

  // employee: change my status
  $('itemRows').addEventListener('change', async e => {
    const sel = e.target.closest('select[data-id]'); if (!sel) return;
    const item = sel.dataset.id, r = records[user][item], patch = { status: sel.value, date: ymd(new Date()) };
    sel.disabled = true;
    try {
      if (r) { await ASQ.update(user, 'training', r.id, patch); Object.assign(r, patch); }
      else records[user][item] = await ASQ.add(user, 'training', { item, ...patch });
    } catch (x) { fail(x); }
    render();
  });

  // download a document, or delete an item
  $('itemRows').addEventListener('click', async e => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const i = items.find(x => x.id === b.dataset.id); if (!i) return;
    if (b.dataset.act === 'del') {
      if (!confirm(`Delete "${i.title}"? It will also disappear from everyone's training record.`)) return;
      try { await ASQ.removeTraining(i.id, i.kind === 'doc'); items = items.filter(x => x !== i); render(); } catch (x) { fail(x); }
      return;
    }
    b.disabled = true;
    try {
      const data = await ASQ.getTrainingFile(i.id); if (!/^data:/.test(data || '')) throw new Error('missing file');
      const a = document.createElement('a'); a.href = data; a.download = i.fileName; a.click();
    } catch (x) { console.error(x); alert('Could not open this document. Check your internet connection and try again.'); }
    b.disabled = false;
  });

  // add training
  $('tKind').onchange = () => {
    const kind = $('tKind').value;
    $('linkBox').classList.toggle('hidden', kind !== 'link');
    $('noteBox').classList.toggle('hidden', kind !== 'task');
    ['fileBox', 'fileHint'].forEach(id => $(id).classList.toggle('hidden', kind !== 'doc'));
  };
  const readFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(f); });
  $('addForm').addEventListener('submit', async e => {
    e.preventDefault();
    const kind = $('tKind').value, title = $('tTitle').value.trim(), item = { kind, title, by: user, added: Date.now() };
    let file = null;
    if (!title) return alert('Please enter a title.');
    if (kind === 'link') {
      item.url = $('tUrl').value.trim();
      if (!isWeb(item.url)) return alert('Please enter a link that starts with https://');
    } else if (kind === 'task') {
      item.note = $('tNote').value.trim();
    } else {
      file = $('tFile').files[0];
      if (!file) return alert('Please choose a file.');
      if (file.size > MAX) return alert('This file is larger than 700 KB. Upload it to a shared drive and add it as a link instead.');
      item.fileName = file.name;
    }
    $('btnAdd').disabled = true;
    try {
      items.push(await ASQ.addTraining(item, file ? await readFile(file) : null));
      $('tTitle').value = $('tUrl').value = $('tNote').value = $('tFile').value = ''; render();
    } catch (x) { fail(x); }
    $('btnAdd').disabled = false;
  });

  try { await loadAll(); render(); }
  catch (e) { console.error(e); $('addCard').classList.add('hidden');
    const why = e.code !== 'permission-denied' ? 'Could not load the training list. Check your internet connection and refresh.'
      : isAdmin ? 'Training is not switched on in the database yet. Publish the latest firestore.rules in the Firebase console, then refresh.'
      : 'Training is not available yet. Please contact your admin.';
    $('itemRows').innerHTML = `<tr><td class="empty">${why}</td></tr>`;
  }
  $('loading').remove();
})();

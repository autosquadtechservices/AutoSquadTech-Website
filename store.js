// ===== AutoSquad data layer =====
// One set of functions used by every page. Saves to Firebase when firebase-config.js has an
// apiKey, otherwise to this browser (localStorage). Needs users.js loaded first.
(function () {
    const DOMAIN = 'autosquadtech.com';                 // sign-in emails are username@autosquadtech.com (never emailed)
    const DEFAULT_PASSWORD = 'info1234';
    const cfg = window.ASQ_FIREBASE_CONFIG || {};
    const useFirebase = !!(cfg.apiKey && window.firebase);

    // ---------- small helpers ----------
    const ls = {
        get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
        set(k, v) { localStorage.setItem(k, JSON.stringify(v)); }
    };
    const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const clean = o => JSON.parse(JSON.stringify(o));   // drops undefined values (Firestore rejects them)

    // ---------- who is signed in on this page ----------
    const KEYS = ['asq_user', 'asq_username', 'asq_name', 'asq_role', 'asq_auth'];
    function getSession() {
        const g = k => sessionStorage.getItem(k) || localStorage.getItem(k);
        if (g('asq_auth') !== '1' || !g('asq_username')) return null;
        return { username: g('asq_username'), name: g('asq_name') || g('asq_username'), role: g('asq_role') || 'Employee' };
    }
    function setSession(u, remember) {
        clearSession();
        const st = remember ? localStorage : sessionStorage;
        st.setItem('asq_username', u.username); st.setItem('asq_name', u.name);
        st.setItem('asq_role', u.role); st.setItem('asq_auth', '1');
    }
    function clearSession() { KEYS.forEach(k => { sessionStorage.removeItem(k); localStorage.removeItem(k); }); }

    // =====================================================================
    // Browser-only storage (test mode)
    // =====================================================================
    const Local = {
        mode: 'local',
        async ready() { return getSession(); },
        async signIn(input, password) {
            const u = asqFindUser(input);
            if (!u || (await asqHash(u, password)) !== asqCurrentHash(u)) throw new Error('bad-login');
            return u;
        },
        async signOut() {},
        async changePassword(u, current, next) {
            if ((await asqHash(u, current)) !== asqCurrentHash(u)) throw new Error('bad-login');
            asqSaveHash(u, await asqHash(u, next));
        },

        async getProfile(un) { return ls.get('asq_profile_' + un, null); },
        async saveProfile(un, p) { ls.set('asq_profile_' + un, p); },

        async list(un, kind) { return ls.get('asq_' + kind + '_' + un, []).map(x => ({ ...x, id: String(x.id) })); },
        async add(un, kind, item) { const a = ls.get('asq_' + kind + '_' + un, []); item.id = newId(); a.push(item); ls.set('asq_' + kind + '_' + un, a); return item; },
        async update(un, kind, id, patch) { const a = ls.get('asq_' + kind + '_' + un, []).map(x => String(x.id) === String(id) ? { ...x, ...patch } : x); ls.set('asq_' + kind + '_' + un, a); },
        async remove(un, kind, id) { ls.set('asq_' + kind + '_' + un, ls.get('asq_' + kind + '_' + un, []).filter(x => String(x.id) !== String(id))); },

        async setLive(un, live) { ls.set('asq_livepub_' + un, live || null); },
        async getLive(un) { return ls.get('asq_livepub_' + un, null); },

        async listHolidays(un) { const all = ls.get('asq_holidays', []); return un ? all.filter(h => h.username === un) : all; },
        async addHoliday(h) { const all = ls.get('asq_holidays', []); h.id = newId(); all.push(h); ls.set('asq_holidays', all); return h; },
        async updateHoliday(id, patch) { ls.set('asq_holidays', ls.get('asq_holidays', []).map(h => h.id === id ? { ...h, ...patch } : h)); },
        async removeHoliday(id) { ls.set('asq_holidays', ls.get('asq_holidays', []).filter(h => h.id !== id)); },

        async listTraining() { return ls.get('asq_trainingitems', []); },
        async addTraining(item, data) { item.id = newId(); if (data) ls.set('asq_trainingfile_' + item.id, data); ls.set('asq_trainingitems', [...ls.get('asq_trainingitems', []), item]); return item; },
        async getTrainingFile(id) { return ls.get('asq_trainingfile_' + id, null); },
        async removeTraining(id) { ls.set('asq_trainingitems', ls.get('asq_trainingitems', []).filter(x => x.id !== id)); localStorage.removeItem('asq_trainingfile_' + id); }
    };
    // keep the names used before this change, so earlier saved hours/tasks are not lost
    const kindKey = { entries: 'hours', tasks: 'tasks' };
    ['list', 'add', 'update', 'remove'].forEach(fn => {
        const orig = Local[fn];
        Local[fn] = (un, kind, ...rest) => orig.call(Local, un, kindKey[kind] || kind, ...rest);
    });

    // =====================================================================
    // Firebase (shared between everyone)
    // =====================================================================
    let auth, db;
    function init() {
        if (db) return;
        if (!firebase.apps.length) firebase.initializeApp(cfg);
        auth = firebase.auth(); db = firebase.firestore();
    }
    const email = un => un + '@' + DOMAIN;
    const emp = un => db.collection('employees').doc(un);
    const BAD = ['auth/user-not-found', 'auth/invalid-credential', 'auth/invalid-login-credentials', 'auth/wrong-password'];

    const Fire = {
        mode: 'firebase',
        async ready() {
            init();
            const s = getSession();
            const user = await new Promise(r => { const off = auth.onAuthStateChanged(x => { off(); r(x); }); });
            if (!user || !s || user.email !== email(s.username)) return null;
            return s;
        },
        async signIn(input, password, remember) {
            init();
            const u = asqFindUser(input);
            if (!u) throw new Error('bad-login');
            await auth.setPersistence(remember ? firebase.auth.Auth.Persistence.LOCAL : firebase.auth.Auth.Persistence.SESSION);
            try {
                await auth.signInWithEmailAndPassword(email(u.username), password);
            } catch (e) {
                // first ever sign-in with the default password creates the account
                if (password === DEFAULT_PASSWORD && BAD.includes(e.code)) {
                    try { await auth.createUserWithEmailAndPassword(email(u.username), password); }
                    catch (e2) { throw new Error('bad-login'); }
                } else if (BAD.includes(e.code)) { throw new Error('bad-login'); }
                else throw e;
            }
            return u;
        },
        async signOut() { init(); await auth.signOut(); },
        async changePassword(u, current, next) {
            init();
            try {
                if (auth.currentUser && auth.currentUser.email === email(u.username)) {
                    await auth.currentUser.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(email(u.username), current));
                } else {
                    await this.signIn(u.username, current, false);
                }
            } catch (e) { throw new Error('bad-login'); }
            await auth.currentUser.updatePassword(next);
        },

        async getProfile(un) { init(); const d = await emp(un).get(); return d.exists ? (d.data().profile || null) : null; },
        async saveProfile(un, p) { init(); await emp(un).set({ profile: clean(p) }, { merge: true }); },

        async list(un, kind) { init(); const q = await emp(un).collection(kind).get(); return q.docs.map(d => ({ ...d.data(), id: d.id })); },
        async add(un, kind, item) { init(); const ref = emp(un).collection(kind).doc(); item.id = ref.id; await ref.set(clean(item)); return item; },
        async update(un, kind, id, patch) { init(); await emp(un).collection(kind).doc(String(id)).update(clean(patch)); },
        async remove(un, kind, id) { init(); await emp(un).collection(kind).doc(String(id)).delete(); },

        async setLive(un, live) { init(); await emp(un).set({ live: live ? clean(live) : null }, { merge: true }); },
        async getLive(un) { init(); const d = await emp(un).get(); return d.exists ? (d.data().live || null) : null; },

        async listHolidays(un) {
            init();
            const col = db.collection('holidays');
            const q = await (un ? col.where('username', '==', un) : col).get();
            return q.docs.map(d => ({ ...d.data(), id: d.id }));
        },
        async addHoliday(h) { init(); const ref = db.collection('holidays').doc(); h.id = ref.id; await ref.set(clean(h)); return h; },
        async updateHoliday(id, patch) { init(); await db.collection('holidays').doc(id).update(clean(patch)); },
        async removeHoliday(id) { init(); await db.collection('holidays').doc(id).delete(); },

        // Admin documents: Firestore collection that only the admin account can read or write
        async listAdminDocs() { init(); const q = await db.collection('adminDocs').get(); return q.docs.map(d => ({ ...d.data(), id: d.id })); },
        async addAdminDoc(doc) { init(); const ref = db.collection('adminDocs').doc(); doc.id = ref.id; await ref.set(clean(doc)); return doc; },
        async removeAdminDoc(id) { init(); await db.collection('adminDocs').doc(id).delete(); },

        // Training list: every employee can read it and add to it (see firestore.rules).
        // File contents are kept in a second collection so the list stays quick to load.
        async listTraining() { init(); const q = await db.collection('training').get(); return q.docs.map(d => ({ ...d.data(), id: d.id })); },
        async addTraining(item, data) {
            init();
            const ref = db.collection('training').doc(), batch = db.batch();
            item.id = ref.id; batch.set(ref, clean(item));
            if (data) batch.set(db.collection('trainingFiles').doc(ref.id), { data, by: item.by });
            await batch.commit(); return item;
        },
        async getTrainingFile(id) { init(); const d = await db.collection('trainingFiles').doc(id).get(); return d.exists ? d.data().data : null; },
        async removeTraining(id, hasFile) {
            init();
            const batch = db.batch();
            batch.delete(db.collection('training').doc(id));
            if (hasFile) batch.delete(db.collection('trainingFiles').doc(id));
            await batch.commit();
        }
    };

    // =====================================================================
    // Demo mode (?demo=1): sample November data, kept in memory only.
    // Nothing is read from or written to Firebase or this browser's storage.
    // =====================================================================
    const DEMO = new URLSearchParams(location.search).get('demo') === '1';
    let Demo = null;
    if (DEMO) {
        // the page behaves as if today is Monday 30 November 2026, 7:30 PM (IST), so the whole month is filled
        const RealDate = Date, offset = new RealDate('2026-11-30T19:30:00+05:30').getTime() - RealDate.now();
        class DemoDate extends RealDate {
            constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); }
            static now() { return RealDate.now() + offset; }
        }
        window.Date = DemoDate;

        let seed = 20261129;
        const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
        const pick = a => a[Math.floor(rnd() * a.length)];
        const pad = n => String(n).padStart(2, '0');
        const day = n => '2026-11-' + pad(n);
        const hhmm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);

        const PROFILES = {
            'ajay.singarapu':        { desig: 'Firmware Engineer',          dept: 'Embedded' },
            'ajay.eshwaroju':        { desig: 'Hardware Design Engineer',   dept: 'Hardware' },
            'lekhana.vatsavayi':     { desig: 'Embedded Software Engineer', dept: 'Embedded' },
            'chandhanika.kokkula':   { desig: 'Test Engineer',              dept: 'Validation' },
            'varshitha.revelli':     { desig: 'AI Intern',                  dept: 'GenAI & Automation' },
            'sailakshmi.kuppireddy': { desig: 'IoT Engineer',               dept: 'Connectivity' },
            'suraj.sanga':           { desig: 'Admin',                      dept: 'Management' },
            'lakshmi.sanga':         { desig: 'HR & Accounts',              dept: 'Administration' },
            'sunitha.sanga':         { desig: 'Office Manager',             dept: 'Administration' }
        };
        const TASKS = {
            Embedded: ['Fixed CAN bus timeout in BMS firmware', 'Code review for OTA update module', 'Wrote unit tests for UART driver', 'Bring-up of new MCU board', 'Optimised power mode transitions'],
            Hardware: ['Schematic review for sensor board', 'PCB layout corrections', 'Component selection for power stage', 'Prototype soldering and testing'],
            Validation: ['Ran regression tests on firmware v2.3', 'Logged and verified defects', 'HIL test bench setup', 'Prepared test report'],
            'GenAI & Automation': ['Prompt design for test case generation', 'Traceability matrix with LLM', 'Cleaned requirement dataset', 'Built working hours portal'],
            Connectivity: ['BLE pairing stability fixes', 'LoRa range testing', 'MQTT cloud integration', 'Wi-Fi provisioning flow'],
            Management: ['Client call and project review', 'Sprint planning', 'Approved purchase orders'],
            Administration: ['Payroll preparation', 'Vendor invoices', 'Attendance records', 'Office supplies and admin']
        };
        const people = ASQ_USERS.map(u => u.username);
        // last week split: group A works Mon-Wed (23-25), leave Thu-Sat (26-28); group B the opposite
        const GROUP_A = ['ajay.singarapu', 'lekhana.vatsavayi', 'varshitha.revelli', 'lakshmi.sanga'];
        const GROUP_B = ['ajay.eshwaroju', 'chandhanika.kokkula', 'sailakshmi.kuppireddy', 'sunitha.sanga'];

        const data = { profiles: {}, entries: {}, tasks: {}, live: {}, holidays: [], docs: [], training: {}, items: [], files: {} };
        let idn = 0; const id = () => 'demo' + (++idn);
        const H = (username, from, to, type, reason, status, note) => {
            const u = ASQ_USERS.find(x => x.username === username);
            const days = Math.round((new RealDate(to + 'T00:00') - new RealDate(from + 'T00:00')) / 86400000) + 1;
            data.holidays.push({ id: id(), username, name: u.name, from, to, days, type, reason, status, adminNote: note || '', created: new RealDate(from + 'T09:00').getTime() - 5 * 86400000 });
        };
        // holidays
        GROUP_A.forEach(u => H(u, day(26), day(28), 'Casual leave', 'Family function', 'Approved', 'Approved'));
        GROUP_B.forEach(u => H(u, day(23), day(25), 'Personal leave', 'Travelling home', 'Approved', 'Approved'));
        ['ajay.singarapu', 'sailakshmi.kuppireddy', 'lakshmi.sanga'].forEach(u => H(u, day(9), day(9), 'Festival holiday', 'Diwali', 'Approved', 'Happy Diwali!'));
        H('chandhanika.kokkula', day(12), day(13), 'Sick leave', 'Fever', 'Approved', 'Get well soon');
        H('varshitha.revelli', day(17), day(17), 'Personal leave', 'College exam', 'Approved', 'All the best');
        H('lekhana.vatsavayi', day(19), day(20), 'Casual leave', 'Wedding in family', 'Approved', '');
        H('sunitha.sanga', day(18), day(18), 'Personal leave', 'Bank work', 'Not approved', 'Month-end closing, please reschedule');
        H('ajay.eshwaroju', '2026-12-24', '2026-12-25', 'Festival holiday', 'Christmas with family', 'Pending');
        H('varshitha.revelli', '2026-12-31', '2026-12-31', 'Casual leave', 'New Year travel', 'Pending');
        H('sailakshmi.kuppireddy', '2026-12-07', '2026-12-08', 'Sick leave', 'Doctor appointment', 'Pending');
        // more requests so approvals (single and bulk) can be tried
        H('ajay.singarapu', '2026-12-04', '2026-12-04', 'Personal leave', 'Passport appointment', 'Pending');
        H('lekhana.vatsavayi', '2026-12-10', '2026-12-11', 'Casual leave', 'Sister\'s engagement', 'Pending');
        H('chandhanika.kokkula', '2026-12-14', '2026-12-16', 'Personal leave', 'House shifting', 'Pending');
        H('lakshmi.sanga', '2026-12-18', '2026-12-18', 'Casual leave', 'Parent-teacher meeting', 'Pending');
        H('sunitha.sanga', '2026-12-21', '2026-12-23', 'Festival holiday', 'Village festival', 'Pending');
        H('varshitha.revelli', '2026-12-28', '2026-12-29', 'Personal leave', 'College project submission', 'Pending');
        H('ajay.eshwaroju', '2026-12-02', '2026-12-02', 'Sick leave', 'Dental appointment', 'Pending');
        H('sailakshmi.kuppireddy', '2026-12-30', '2026-12-31', 'Casual leave', 'Year-end trip', 'Pending');
        H('lekhana.vatsavayi', '2026-11-05', '2026-11-05', 'Sick leave', 'Migraine', 'Not approved', 'Release day, please work from home if possible');
        H('ajay.singarapu', '2026-11-30', '2026-11-30', 'Personal leave', 'Bike service', 'Not approved', 'Client demo today');
        // extra pending requests for testing scroll + bulk approval
        H('varshitha.revelli', '2026-12-03', '2026-12-03', 'Sick leave', 'Cold and fever', 'Pending');
        H('lakshmi.sanga', '2026-12-05', '2026-12-05', 'Personal leave', 'Bank KYC visit', 'Pending');
        H('sunitha.sanga', '2026-12-09', '2026-12-09', 'Casual leave', 'Child school function', 'Pending');
        H('ajay.singarapu', '2026-12-11', '2026-12-12', 'Casual leave', 'Cousin wedding', 'Pending');
        H('sailakshmi.kuppireddy', '2026-12-15', '2026-12-15', 'Personal leave', 'Driving licence test', 'Pending');
        H('chandhanika.kokkula', '2026-12-17', '2026-12-17', 'Sick leave', 'Eye check-up', 'Pending');
        H('lekhana.vatsavayi', '2026-12-19', '2026-12-19', 'Personal leave', 'Visa appointment', 'Pending');
        H('ajay.eshwaroju', '2026-12-26', '2026-12-26', 'Casual leave', 'Family get-together', 'Pending');
        H('lakshmi.sanga', '2026-12-30', '2026-12-31', 'Festival holiday', 'New Year with family', 'Pending');
        H('sunitha.sanga', '2026-12-28', '2026-12-28', 'Personal leave', 'Home repair work', 'Pending');

        const onLeave = (u, d) => data.holidays.some(h => h.username === u && h.status === 'Approved' && h.from <= d && h.to >= d);
        people.forEach(u => {
            const meta = PROFILES[u] || { desig: '', dept: 'Embedded' }, ent = [], tk = [];
            data.profiles[u] = { name: ASQ_USERS.find(x => x.username === u).name, phone: '+91 98' + String(Math.floor(rnd() * 1e8)).padStart(8, '0'), desig: meta.desig, dept: meta.dept, email: u + '@autosquadtech.com', shiftS: '09:00', shiftE: '18:00', daily: 8, weekly: 48 };
            for (let n = 1; n <= 30; n++) {
                const d = day(n), dow = new RealDate(d + 'T00:00').getDay();
                if (dow === 0) continue;                                         // Sunday off
                if (onLeave(u, d)) continue;
                if (n >= 23 && n <= 28 && ((GROUP_A.includes(u) && n >= 26) || (GROUP_B.includes(u) && n <= 25))) continue;
                if (u === 'sunitha.sanga' && n === 18) continue;                 // leave not approved -> absent
                if (u === 'ajay.eshwaroju' && n === 6) continue;                 // one unplanned absence
                if (u === 'chandhanika.kokkula' && n === 21) continue;           // one unplanned absence
                const sat = dow === 6;
                let start = 525 + Math.floor(rnd() * 20);                                        // 8:45 - 9:04
                if (rnd() < 0.08) start += 25;                                                  // occasional late login
                const len = sat ? 300 : 540 + Math.floor(rnd() * 60) - (rnd() < 0.08 ? 120 : 0); // ~9-10h (Saturday half day), sometimes short
                const brk = sat ? 0 : pick([30, 45, 60, 60]);
                ent.push({ id: id(), date: d, start: hhmm(start), end: hhmm(Math.min(start + len, 1430)), breakMin: brk });
                const list = TASKS[meta.dept] || TASKS.Embedded, k = sat ? 1 : 1 + Math.floor(rnd() * 2);
                for (let i = 0; i < k; i++) tk.push({ id: id(), date: d, text: pick(list), hours: sat ? 3 : pick([1.5, 2, 3, 4]), status: rnd() < 0.85 ? 'Done' : 'In progress' });
            }
            data.entries[u] = ent; data.tasks[u] = tk;
        });

        const copy = x => JSON.parse(JSON.stringify(x));
        const me = ASQ_USERS.find(u => u.role === 'Admin');
        Demo = {
            mode: 'demo',
            async ready() { return { username: me.username, name: me.name, role: me.role }; },
            async signIn() { return me; },
            async signOut() {},
            async changePassword() { throw new Error('Not available in demo mode'); },
            async getProfile(un) { return copy(data.profiles[un] || null); },
            async saveProfile(un, p) { data.profiles[un] = copy(p); },
            async list(un, kind) { return copy((data[kind] || {})[un] || []); },
            async add(un, kind, item) { item.id = id(); ((data[kind][un] = data[kind][un] || [])).push(copy(item)); return item; },
            async update(un, kind, iid, patch) { const x = (data[kind][un] || []).find(y => y.id === iid); if (x) Object.assign(x, patch); },
            async remove(un, kind, iid) { data[kind][un] = (data[kind][un] || []).filter(y => y.id !== iid); },
            async setLive(un, live) { data.live[un] = live ? copy(live) : null; },
            async getLive(un) { return copy(data.live[un] || null); },
            async listHolidays(un) { return copy(un ? data.holidays.filter(h => h.username === un) : data.holidays); },
            async addHoliday(h) { h.id = id(); data.holidays.push(copy(h)); return h; },
            async updateHoliday(hid, patch) { const h = data.holidays.find(x => x.id === hid); if (h) Object.assign(h, patch); },
            async removeHoliday(hid) { data.holidays = data.holidays.filter(x => x.id !== hid); },
            async listAdminDocs() { return copy(data.docs); },
            async addAdminDoc(doc) { doc.id = id(); data.docs.push(copy(doc)); return doc; },
            async removeAdminDoc(did) { data.docs = data.docs.filter(x => x.id !== did); },
            async listTraining() { return copy(data.items); },
            async addTraining(item, file) { item.id = id(); data.items.push(copy(item)); data.files[item.id] = file; return item; },
            async getTrainingFile(tid) { return data.files[tid] || null; },
            async removeTraining(tid) { data.items = data.items.filter(x => x.id !== tid); }
        };
        // keep demo pages linked to each other, and show a banner
        document.addEventListener('DOMContentLoaded', () => {
            document.querySelectorAll('a[href="working-hours.html"],a[href="admin-overview.html"]').forEach(a => a.href = a.getAttribute('href') + '?demo=1');
            const bar = document.createElement('div');
            bar.style.cssText = 'background:#1F2A30;color:#fff;text-align:center;padding:8px 12px;font:600 14px Inter,system-ui,sans-serif';
            bar.textContent = 'Demo data (November 2026) – sample records only, nothing is saved. ';
            const a = document.createElement('a'); a.href = location.pathname; a.textContent = 'Leave demo'; a.style.cssText = 'color:#9FD3FF;margin-left:6px';
            bar.appendChild(a); document.body.prepend(bar);
        });
    }

    window.ASQ = Object.assign(Demo || (useFirebase ? Fire : Local), { getSession, setSession, clearSession });
})();

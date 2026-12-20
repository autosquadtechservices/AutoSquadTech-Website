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
        async removeHoliday(id) { ls.set('asq_holidays', ls.get('asq_holidays', []).filter(h => h.id !== id)); }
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
        async removeAdminDoc(id) { init(); await db.collection('adminDocs').doc(id).delete(); }
    };

    window.ASQ = Object.assign(useFirebase ? Fire : Local, { getSession, setSession, clearSession });
})();

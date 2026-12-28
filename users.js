// ===== AutoSquad employee list =====
// Also add every new employee to the isStaff() list in firestore.rules and publish it in Firebase.
// To add an employee: copy a line, change username + name, and ask your developer for the hash of
// "username:info1234" (the default password). Role can be "Employee" or "Admin".
// Passwords are stored as SHA-256 fingerprints, not as plain text.
const ASQ_USERS = [
    { username: "ajay.singarapu", name: "Ajay Singarapu", role: "Employee", hash: "7e579921a59a2f714f66278fce7b25b55b6f850ce19b16ed0d1c6394eaad8141" },
    { username: "ajay.eshwaroju", name: "Ajay Eshwaroju", role: "Employee", hash: "69e26666de1c9bee940526de3c5f751ab724e39b4ce05f00d91373c04f20d87e" },
    { username: "lekhana.vatsavayi", name: "Lekhana Sree Vatsavayi", role: "Employee", hash: "c276536320b4fce2673dd2af9f9aac4098fb1b4f6db69dffd57f2f257d02c7ec" },
    { username: "chandhanika.kokkula", name: "Kokkula Chandhanika", role: "Employee", hash: "46ebf6005211fc41c29abdef0ba33c88a8ab018576cff7ace8c5930aa49e6a68" },
    { username: "varshitha.revelli", name: "Varshitha Revelli", role: "Employee", hash: "55999cbd28d36d3a1d9f8bd189e85c4679f57056c6c9824ebca56b6f081135a5" },
    { username: "sailakshmi.kuppireddy", name: "Sai Lakshmi Kuppireddy", role: "Employee", hash: "f081e77a979c182129793c1db268220e75ebdbf641e99ad30b0dc96d59cfa0d8" },
    { username: "suraj.sanga", name: "Suraj Kumar Sanga", role: "Admin", hash: "d124742cef793d7735c11325b76c9892cb6afe6b39501298c22b4e2b359ee997" },
    { username: "lakshmi.sanga", name: "Lakshmi Devi Sanga", role: "Employee", hash: "1c2b8e67b32813c504deb03847a5e3b672c06865caa2a94fb7703b1d428ad4d8" },
    { username: "sunitha.sanga", name: "Sunitha Sanga", role: "Employee", hash: "c018e64da5ce9a796f570bad2e5cdaf1177a77f666509c1eba3327dd0ff1a315" }
];

// Find an employee by username OR full name (not case-sensitive)
function asqFindUser(input) {
    const q = String(input || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return ASQ_USERS.find(u => u.username === q || u.name.toLowerCase() === q) || null;
}

// Changed passwords are saved in this browser
function asqPasswordOverrides() {
    try { return JSON.parse(localStorage.getItem('asq_pw')) || {}; } catch (e) { return {}; }
}
function asqCurrentHash(user) {
    return asqPasswordOverrides()[user.username] || user.hash;
}
function asqSaveHash(user, hash) {
    const o = asqPasswordOverrides(); o[user.username] = hash;
    localStorage.setItem('asq_pw', JSON.stringify(o));
}
async function asqHash(user, password) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(user.username + ':' + password));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

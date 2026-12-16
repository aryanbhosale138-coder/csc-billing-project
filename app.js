/* सर्व पेजेससाठी सामायिक कोड: Firebase, Auth guard, encrypted storage, bill sync */
'use strict';
const firebaseConfig = {
  apiKey: "AIzaSyCeeSPkvK9QAzoMQZkKXG4S6hgn1EsxXJU",
  authDomain: "csc-bill-753d6.firebaseapp.com",
  databaseURL: "https://csc-bill-753d6-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "csc-bill-753d6",
  storageBucket: "csc-bill-753d6.firebasestorage.app",
  messagingSenderId: "950747829933",
  appId: "1:950747829933:web:2e943ee26ab10b913e1824"
};
const ALLOWED_EMAIL = 'aryanbhosale138@gmail.com';
const LINK_TTL_MS = 15 * 60 * 1000;
const BILLS_LOCAL_KEY = 'csc_all_saved_bills_marathi_v4', DRAFT_LOCAL_KEY = 'csc_current_draft_marathi_v4', PROFILE_LOCAL_KEY = 'csc_center_profile_marathi_v4', GLOBAL_QR_KEY = 'csc_global_qr_code_marathi_v4';
const PENDING_KEY = 'csc_pending_sync_v1', PROFILE_PENDING_KEY = 'csc_pending_profile_v1';
const DATA_KEYS = [BILLS_LOCAL_KEY, DRAFT_LOCAL_KEY, PROFILE_LOCAL_KEY, GLOBAL_QR_KEY, PENDING_KEY, PROFILE_PENDING_KEY];
const DEFAULT_EN_TITLE = 'Customer Bill / Statement', DEFAULT_EN_SUBTITLE = 'Service & Documentation Expense Details • Digital Seva Kendra';
const HDR = { 'Content-Type': 'application/json' };

const $ = id => document.getElementById(id);
const r2 = n => Math.round(n * 100) / 100;
const billBal = b => r2((+b.totalAmount || 0) - (+b.paidAmount || 0));
function formatINR(n) { const v = isNaN(n) ? 0 : n; return (v < 0 ? '-₹' : '₹') + Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function escapeHtml(t) { return (t === null || t === undefined) ? '' : String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function todayStr() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`; }
function statementMsg(name, total, paid, bal) {
  const last = bal < 0 ? `Advance (जास्त जमा): ${formatINR(-bal)}` : `Balance Due (बाकी): ${formatINR(bal)}`;
  return `Customer Bill Statement - ${name}\nTotal Bill: ${formatINR(total)}\nPaid Amount (जमा): ${formatINR(paid)}\n${last}`;
}

/* ================= FIREBASE AUTH ================= */
const FIREBASE_OK = typeof firebase !== 'undefined' && typeof firebase.auth === 'function';
let persistenceReady = Promise.resolve();
if (FIREBASE_OK) {
  firebase.initializeApp(firebaseConfig);
  // LOCAL: युजर स्वतः Logout दाबेपर्यंत सेशन राहते
  persistenceReady = firebase.auth().setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
}
const isOwner = u => !!u && String(u.email || '').toLowerCase() === ALLOWED_EMAIL;

function showSdkError() {
  const d = document.createElement('div');
  d.style.cssText = 'max-width:420px;margin:60px auto;padding:24px;background:#fff;border:1px solid #cbd5e1;border-radius:12px;text-align:center;line-height:1.7';
  d.innerHTML = '<h3>⚠️ Firebase load झाले नाही</h3><p>इंटरनेट तपासा आणि पुन्हा प्रयत्न करा.</p><button type="button" style="margin-top:12px;padding:12px 22px;border:0;border-radius:8px;background:#0f294a;color:#fff;font-weight:700">Retry</button>';
  d.querySelector('button').onclick = () => location.reload();
  document.body.replaceChildren(d);
}
/* Protected पेजेस: Firebase चा मालक युजर नसेल तर login वर पाठवतो */
function requireOwner() {
  return new Promise(resolve => {
    if (!FIREBASE_OK) { showSdkError(); return; }
    firebase.auth().onAuthStateChanged(user => {
      if (isOwner(user)) { resolve(user); return; }
      document.documentElement.style.visibility = 'hidden';
      location.replace('index.html');
    });
    // Back बटणाने cache मधील पेज आले तरी पुन्हा तपासणी
    window.addEventListener('pageshow', e => { if (e.persisted && !isOwner(firebase.auth().currentUser)) location.replace('index.html'); });
  });
}
async function logoutUser() {
  const n = Object.keys(getPending()).length;
  if (!confirm(n ? `${n} change(s) are not synced yet. They stay on this device. Log out anyway?` : 'Log out?')) return;
  await lsFlush();
  await firebase.auth().signOut();
}
/* सध्याचे सेशन न बदलता पासवर्ड तपासण्यासाठी वेगळे, memory-only Firebase instance */
async function verifierSignIn(password) {
  const app = firebase.apps.find(a => a.name === 'verify') || firebase.initializeApp(firebaseConfig, 'verify');
  await app.auth().setPersistence(firebase.auth.Auth.Persistence.NONE);
  const cred = await app.auth().signInWithEmailAndPassword(ALLOWED_EMAIL, password);
  return { user: cred.user, signOut: () => app.auth().signOut() };
}
/* 15 मिनिटांच्या Authenticate / Reset लिंक्स. rid = 2FA विनंतीचा id (Authenticate लिंक + 4-अंकी कोडसाठी) */
async function sendAuthLink(kind, rid) {
  const url = new URL('auth-action.html', location.href);
  url.search = ''; url.hash = '';
  url.searchParams.set('ts', Date.now());
  if (rid) url.searchParams.set('rid', rid);
  if (kind === 'reset') await firebase.auth().sendPasswordResetEmail(ALLOWED_EMAIL, { url: url.href });
  else await firebase.auth().sendSignInLinkToEmail(ALLOWED_EMAIL, { url: url.href, handleCodeInApp: true });
}
/* login झाल्यानंतर जुन्या (20 मिनिटांपेक्षा जुन्या) 2FA विनंत्या Database मधून साफ करतो */
async function cleanupLoginRequests() {
  try {
    const all = await (await fbOk(await fbFetch('login_requests'))).json();
    if (!all) return;
    const old = Date.now() - 20 * 60 * 1000, dead = {};
    Object.entries(all).forEach(([k, v]) => { if (!v || (+v.createdAt || 0) < old) dead[k] = null; });
    if (Object.keys(dead).length) await fbOk(await fbFetch('login_requests', { method: 'PATCH', headers: HDR, body: JSON.stringify(dead) }));
  } catch (e) { /* साफसफाई अयशस्वी झाली तरी चालेल */ }
}
const IS_MR = document.documentElement.lang === 'mr';
const AUTH_ERR = {
  'auth/invalid-credential': ['चुकीचा Password.', 'Wrong password.'],
  'auth/wrong-password': ['चुकीचा Password.', 'Wrong password.'],
  'auth/invalid-login-credentials': ['चुकीचा Password.', 'Wrong password.'],
  'auth/user-not-found': ['या ईमेलचे खाते Firebase मध्ये नाही.', 'No Firebase account for this email.'],
  'auth/too-many-requests': ['खूप प्रयत्न झाले. थोड्या वेळाने प्रयत्न करा किंवा Email Link / Google वापरा.', 'Too many attempts. Try again later or use Email Link / Google.'],
  'auth/network-request-failed': ['इंटरनेट कनेक्शन तपासा.', 'Check your internet connection.'],
  'auth/quota-exceeded': ['आजची ईमेल लिंक मर्यादा संपली आहे (Firebase Spark: दिवसाला 5 sign-in लिंक्स). Password किंवा Google वापरा.', 'Daily email-link limit reached. Use Password or Google.'],
  'auth/operation-not-allowed': ['Firebase Console → Authentication मध्ये हा sign-in प्रकार चालू करा.', 'Enable this sign-in method in Firebase Console → Authentication.'],
  'auth/unauthorized-domain': ['ही वेबसाइट Firebase च्या Authorized domains मध्ये जोडा.', 'Add this site to Firebase Authorized domains.'],
  'auth/unauthorized-continue-uri': ['ही वेबसाइट Firebase च्या Authorized domains मध्ये जोडा.', 'Add this site to Firebase Authorized domains.'],
  'auth/operation-not-supported-in-this-environment': ['फाईल थेट उघडू नका; https वेबसाइट किंवा localhost वरून चालवा.', 'Do not open the file directly; use an https site or localhost.'],
  'auth/popup-blocked': ['Browser ने popup अडवला. Popup ला परवानगी देऊन पुन्हा दाबा.', 'Popup blocked. Allow popups and try again.'],
  'auth/invalid-action-code': ['ही लिंक आधीच वापरली आहे किंवा अवैध आहे.', 'This link was already used or is invalid.'],
  'auth/expired-action-code': ['लिंकची मुदत संपली आहे.', 'This link has expired.'],
  'auth/weak-password': ['Password किमान 6 अक्षरांचा ठेवा.', 'Password must be at least 6 characters.']
};
function authErrorText(e) {
  const c = (e && e.code) || '', hit = AUTH_ERR[c];
  if (hit) return hit[IS_MR ? 0 : 1];
  return (IS_MR ? 'अडचण आली: ' : 'Problem: ') + (c || (e && e.message) || 'unknown');
}
/* बटण दाबल्यावर काम चालू असताना disable करतो (double-click टाळतो) */
async function busy(btn, task) {
  if (!btn) return task();
  const label = btn.textContent; btn.disabled = true; btn.textContent = IS_MR ? '⏳ थांबा...' : '⏳ Please wait...';
  try { await task(); } finally { btn.disabled = false; btn.textContent = label; }
}
/* पासवर्ड बरोबर आहे का ते चालू सेशन न बदलता तपासतो */
async function verifyPassword(password) {
  if (!password) throw new Error(IS_MR ? '⚠️ Password टाका.' : '⚠️ Enter your password.');
  let session;
  try { session = await verifierSignIn(password); }
  catch (e) { throw new Error('❌ ' + authErrorText(e)); }
  await session.signOut().catch(() => {});
}

/* ================= ENCRYPTED LOCAL STORAGE (AES-GCM) ================= */
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('csc_vault', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('kv', mode), req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
let keyPromise = null;
function deviceKey() {
  if (!keyPromise) keyPromise = (async () => {
    let k = await idb('readonly', s => s.get('aesKey'));
    if (k) return k;
    k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    try { await idb('readwrite', s => s.add(k, 'aesKey')); return k; }
    catch (e) { return await idb('readonly', s => s.get('aesKey')); } // दुसऱ्या tab ने आधी तयार केली
  })();
  return keyPromise;
}
async function sealBytes(text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deviceKey(), new TextEncoder().encode(text));
  return { iv, data: new Uint8Array(data) };
}
async function openBytes(box) {
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, await deviceKey(), box.data));
}
const toB64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); };
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));


/* ================= FACE RECORD (फक्त या डिव्हाइसवर, AES-GCM encrypted) ================= */
async function faceLoad() {
  const box = await idb('readonly', st => st.get('face'));
  if (!box) return null;
  try { return JSON.parse(await openBytes(box)); } catch (e) { return { unreadable: true }; }
}
async function faceSave(descriptors, password) {
  const box = await sealBytes(JSON.stringify({ descriptors, password, savedAt: Date.now() }));
  await idb('readwrite', st => st.put(box, 'face'));
}
const faceRemove = () => idb('readwrite', st => st.delete('face'));
/* Password reset नंतर face record मधील password अपडेट (face पुन्हा सेव्ह न करता) */
async function faceRepass(newPassword) {
  const r = await faceLoad();
  if (r && r.descriptors) await faceSave(r.descriptors, newPassword);
}

/* जुन्या (ENC_V1) डेटाचे एकदाच migration */
async function decryptLegacy(stored) {
  const SALT = 'CSC_VAULT_753D6_ARYAN_SECURE_SALT_2026', enc = new TextEncoder();
  const raw = [localStorage.getItem('csc_stable_device_seed_v1') || '', navigator.userAgent || '', navigator.language || '', Intl.DateTimeFormat().resolvedOptions().timeZone || ''].join('|');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(raw + '|' + SALT)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const mat = await crypto.subtle.importKey('raw', enc.encode(ALLOWED_EMAIL + '|' + hash), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode(SALT), iterations: 100000, hash: 'SHA-256' }, mat, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const bytes = fromB64(stored.slice(7));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)));
}

const memVault = new Map();
let writeChain = Promise.resolve();
const lsGet = k => memVault.has(k) ? memVault.get(k) : null;
function lsSet(k, v) {
  memVault.set(k, v);
  writeChain = writeChain.then(async () => {
    if (memVault.get(k) !== v) return; // नंतरचे नवीन मूल्य रांगेत आहे
    const box = await sealBytes(v);
    localStorage.setItem(k, 'ENC_V2:' + toB64(box.iv) + '.' + toB64(box.data));
  }).catch(e => console.warn('save failed', k, e));
  return writeChain;
}
function lsRemove(k) {
  memVault.delete(k);
  writeChain = writeChain.then(() => { if (!memVault.has(k)) localStorage.removeItem(k); });
  return writeChain;
}
const lsFlush = () => writeChain;
async function readStored(k) {
  const raw = localStorage.getItem(k);
  if (!raw) { memVault.delete(k); return; }
  try {
    if (raw.startsWith('ENC_V2:')) { const [iv, data] = raw.slice(7).split('.'); memVault.set(k, await openBytes({ iv: fromB64(iv), data: fromB64(data) })); }
    else await lsSet(k, raw.startsWith('ENC_V1:') ? await decryptLegacy(raw) : raw);
  } catch (e) {
    // वाचता आले नाही तरी डेटा कधीही डिलीट करत नाही
    try { localStorage.setItem(k + '__unreadable_backup', raw); } catch (_) {}
    console.warn('could not decrypt', k);
  }
}
async function hydrateVault() {
  // जुन्या कोडमधील धोकादायक नोंदी (face record मध्ये पासवर्ड होता)
  ['csc_owner_biometric_face_v4', 'csc_owner_totp_secret_v1', 'csc_device_auth_session_v6', 'csc_email_link_pending_v1', 'csc_lock_until_ts_v1'].forEach(k => localStorage.removeItem(k));
  for (const k of DATA_KEYS) await readStored(k);
}
window.addEventListener('storage', e => { if (DATA_KEYS.includes(e.key)) writeChain = writeChain.then(() => readStored(e.key)).catch(() => {}); });
document.addEventListener('visibilitychange', () => { if (document.body) document.body.classList.toggle('privacy-blur', document.hidden); });

/* ================= REALTIME DATABASE & SYNC ================= */
async function fbFetch(path, opt = {}, ms = 8000) {
  const user = FIREBASE_OK && firebase.auth().currentUser;
  if (!user) throw new Error('Not signed in');
  const run = async force => {
    const token = await user.getIdToken(force);
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try { return await fetch(`${firebaseConfig.databaseURL}/${path}.json?auth=${encodeURIComponent(token)}`, { ...opt, signal: c.signal }); }
    finally { clearTimeout(t); }
  };
  let res = await run(false);
  if (res.status === 401) res = await run(true);
  return res;
}
async function fbOk(res) { if (!res.ok) { const e = new Error(res.status === 401 || res.status === 403 ? `Permission denied (${res.status})` : `HTTP ${res.status}`); e.http = res.status; throw e; } return res; }

const readJson = (k, fallback) => { try { return JSON.parse(lsGet(k)) || fallback; } catch (e) { return fallback; } };
const getPending = () => readJson(PENDING_KEY, {});
const markPending = (id, op) => { const p = getPending(); p[id] = op; lsSet(PENDING_KEY, JSON.stringify(p)); };
const clearPending = id => { const p = getPending(); delete p[id]; lsSet(PENDING_KEY, JSON.stringify(p)); };
const getPendingProfile = () => readJson(PROFILE_PENDING_KEY, {});
const loadLocalBills = () => readJson(BILLS_LOCAL_KEY, []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
const deletedIds = new Set();

async function pushBill(id) {
  const op = getPending()[id];
  if (!op) return;
  if (op === 'del') { await fbOk(await fbFetch(`bills/${encodeURIComponent(id)}`, { method: 'DELETE' })); if (getPending()[id] === 'del') clearPending(id); return; }
  const bill = loadLocalBills().find(b => b.id === id);
  if (bill) await fbOk(await fbFetch(`bills/${encodeURIComponent(id)}`, { method: 'PUT', headers: HDR, body: JSON.stringify(bill) }));
  const now = loadLocalBills().find(b => b.id === id);
  if (getPending()[id] === 'put' && (!now || !bill || now.updatedAt === bill.updatedAt)) clearPending(id);
}
async function syncPending() {
  const pp = getPendingProfile();
  if (Object.keys(pp).length) {
    await fbOk(await fbFetch('profile', { method: 'PATCH', headers: HDR, body: JSON.stringify(pp) }));
    if (JSON.stringify(getPendingProfile()) === JSON.stringify(pp)) lsRemove(PROFILE_PENDING_KEY);
  }
  for (const id of Object.keys(getPending())) await pushBill(id);
}
/* Cloud + local एकत्र करतो. परत: { bills, online, error } */
async function syncBills() {
  let error = '';
  try { await syncPending(); } catch (e) { error = e.http ? `Save blocked: ${e.message}` : ''; }
  try {
    const t0 = Date.now();
    const data = await (await fbOk(await fbFetch('bills'))).json();
    const pend = getPending(), map = new Map();
    Object.values(data || {}).forEach(b => { if (b && b.id && pend[b.id] !== 'del' && !deletedIds.has(b.id)) map.set(b.id, b); });
    loadLocalBills().forEach(b => { if (b.id && !deletedIds.has(b.id) && (pend[b.id] === 'put' || (b.updatedAt || 0) >= t0)) map.set(b.id, b); });
    const bills = [...map.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    await lsSet(BILLS_LOCAL_KEY, JSON.stringify(bills));
    return { bills, online: true, error };
  } catch (e) {
    return { bills: loadLocalBills(), online: false, error: e.http ? e.message : 'Offline' };
  }
}
/* लगेच local मध्ये सेव्ह; cloud ची promise वेगळी देतो */
function saveBillRecord(record) {
  const bills = loadLocalBills().filter(b => b.id !== record.id);
  bills.unshift(record); deletedIds.delete(record.id);
  lsSet(BILLS_LOCAL_KEY, JSON.stringify(bills)); markPending(record.id, 'put');
  return { bills, cloud: pushBill(record.id) };
}
function deleteBillRecord(id) {
  const bills = loadLocalBills().filter(b => b.id !== id);
  deletedIds.add(id);
  lsSet(BILLS_LOCAL_KEY, JSON.stringify(bills)); markPending(id, 'del');
  return { bills, cloud: pushBill(id) };
}

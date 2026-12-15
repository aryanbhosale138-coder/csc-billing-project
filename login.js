/* Login पेज: Password, 2FA, Face, Google. प्रत्येक पद्धत स्वतंत्र. */
'use strict';
let totp = null;

function msg(prefix, err = '', ok = '') { $(prefix + 'Err').textContent = err; $(prefix + 'Ok').textContent = ok; }
function show(view) {
  faceStop();
  if (totp) { totp.session.signOut().catch(() => {}); totp = null; }
  if (view !== 'tfaView') tfaStop();
  ['mainView', 'tfaView', 'faceView'].forEach(v => { $(v).hidden = v !== view; });
  $('totpCodeForm').hidden = true; $('totpPassForm').hidden = false;
  ['pass', 'totpPass', 'totpCode'].forEach(i => { $(i).value = ''; });
  $('rescan').hidden = true;
  msg('main'); msg('tfa'); msg('face');
}
let going = false;   // दोनदा navigation टाळतो (auth listener + Face login)
const goDashboard = () => { if (going) return; going = true; location.replace('dashboard.html'); };

/* ---- Password (वेगळी लॉक/एक्सपायरी नाही; ब्रूट-फोर्स रोखणे Firebase च्या too-many-requests वर) ---- */
async function withPassword(password, action) {
  if (!password) throw new Error('⚠️ Password टाका.');
  try {
    const out = await action();
    localStorage.removeItem('csc_failed_login_count_v2');
    return out;
  } catch (e) {
    if (!['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(e.code)) throw new Error('❌ ' + authErrorText(e));
    const n = (+localStorage.getItem('csc_failed_login_count_v2') || 0) + 1;
    localStorage.setItem('csc_failed_login_count_v2', n);
    throw new Error('❌ चुकीचा Password.' + (n >= 3 ? ' Password विसरला असाल तर "Forgot Password", Email Link किंवा Google वापरा.' : ''));
  }
}
$('passForm').onsubmit = e => {
  e.preventDefault(); msg('main');
  busy($('passBtn'), async () => {
    try { await withPassword($('pass').value, async () => { await persistenceReady; await firebase.auth().signInWithEmailAndPassword(ALLOWED_EMAIL, $('pass').value); }); }
    catch (err) { msg('main', err.message); }
  });
};
$('eye').onclick = () => { $('pass').type = $('pass').type === 'password' ? 'text' : 'password'; };
$('forgotBtn').onclick = async () => {
  const btn = $('forgotBtn'); msg('main'); btn.disabled = true;
  try {
    await sendAuthLink('reset');
    msg('main', '', '✅ Reset लिंक Gmail वर पाठवली (15 मिनिटे वैध). Spam फोल्डरही तपासा.');
    setTimeout(() => { btn.disabled = false; }, 30000);   // वारंवार ईमेल मर्यादा टाळण्यासाठी 30s थांबा
  } catch (e) { btn.disabled = false; msg('main', '❌ ' + authErrorText(e)); }
};

/* ---- Google ---- */
$('googleBtn').onclick = () => {
  msg('main');
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ login_hint: ALLOWED_EMAIL, prompt: 'select_account' });
  // popup थेट click मध्येच उघडावा लागतो, म्हणून आधी await नाही
  firebase.auth().signInWithPopup(provider).then(async res => {
    if (!isOwner(res.user)) { await firebase.auth().signOut(); msg('main', `❌ फक्त ${ALLOWED_EMAIL} ला प्रवेश आहे.`); }
  }).catch(e => { if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) msg('main', '❌ ' + authErrorText(e)); });
};

/* ---- 2FA: Email link + 4-अंकी कोड ----
   मुख्य साईटवर कोड दिसतो → Gmail ची लिंक उघडून तोच कोड तिथे टाकला की Gmail चे पेज फक्त "Authenticate यशस्वी" दाखवते
   (स्वतः login करत नाही) आणि ही साईट (जिथे कोड दिसतो) login होते. दोन्ही पेजेस Database च्या login_requests/<rid> मधून बोलतात. */
$('open2fa').onclick = () => show('tfaView');
const TFA_KEY = 'csc_tfa_pending_v1', TFA_MS = 15 * 60 * 1000, B32L = 'abcdefghijklmnopqrstuvwxyz234567';
let tfa = null, cooldown = null;
async function rtdb(path, method = 'GET', body) {   // login आधीची विनंती: auth token शिवाय (rules मर्यादित ठेवतात)
  const c = new AbortController(), timer = setTimeout(() => c.abort(), 8000);
  try {
    const res = await fetch(`${firebaseConfig.databaseURL}/${path}.json`, { method, body: body === undefined ? undefined : JSON.stringify(body), signal: c.signal });
    if (!res.ok) { const e = new Error('HTTP ' + res.status); e.http = res.status; throw e; }
    return await res.json();
  } finally { clearTimeout(timer); }
}
const randRid = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => B32L[b % 32]).join('');
function randCode() {   // 0000–9999, modulo bias शिवाय
  const a = new Uint32Array(1), max = 4294967296 - (4294967296 % 10000);
  do { crypto.getRandomValues(a); } while (a[0] >= max);
  return String(a[0] % 10000).padStart(4, '0');
}
const tfaLeft = t => t.created + TFA_MS - (Date.now() + t.offset);   // offset = Firebase server वेळ − या डिव्हाइसची वेळ
const tfaForget = () => { try { sessionStorage.removeItem(TFA_KEY); } catch (e) {} };
function tfaStop() {
  if (tfa) { tfa.stopped = true; clearTimeout(tfa.poll); clearInterval(tfa.tick); }
  tfa = null; tfaForget(); clearInterval(cooldown);
  $('codeShow').hidden = true; $('linkCancel').hidden = true;
  $('linkBtn').disabled = false; $('linkBtn').textContent = 'Send Authenticate Link';
}
function tfaRun(t) {
  tfa = t;
  try { sessionStorage.setItem(TFA_KEY, JSON.stringify({ rid: t.rid, code: t.code, created: t.created, offset: t.offset })); } catch (e) {}   // पेज रिफ्रेश/टॅब रीलोड झाला तरी तोच कोड
  $('bigCode').textContent = t.code; $('codeShow').hidden = false; $('linkCancel').hidden = false;
  const tick = () => {
    const ms = tfaLeft(t);
    if (ms <= 0) { if (tfa === t) { tfaStop(); msg('tfa', '⌛ 15 मिनिटांची मुदत संपली. नवीन कोड आणि लिंक मागा.'); } return; }
    $('codeTimer').textContent = `Gmail वरील लिंक उघडून हा कोड टाका • वेळ बाकी ${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  };
  tick(); t.tick = setInterval(tick, 1000);
  tfaPoll(t);
}
async function tfaPoll(t) {   // Gmail पेजने link लिहिली का ते दर 2 सेकंदाला तपासतो
  if (tfa !== t || t.finishing) return;
  let link = null;
  try { link = await rtdb(`login_requests/${t.rid}/link`); } catch (e) { /* ऑफलाईन/तात्पुरती चूक: पुन्हा प्रयत्न */ }
  if (tfa !== t || t.finishing) return;
  if (typeof link === 'string' && link) { tfaFinish(t, link); return; }
  t.poll = setTimeout(() => tfaPoll(t), 2000);
}
async function tfaFinish(t, link) {
  t.finishing = true; clearInterval(t.tick); clearTimeout(t.poll);
  msg('tfa', '', '✅ Authenticate यशस्वी. Login होत आहे...');
  try {
    await persistenceReady;
    await firebase.auth().signInWithEmailLink(ALLOWED_EMAIL, link);
    tfaForget();
    goDashboard();
  } catch (e) {
    if (e.code === 'auth/network-request-failed' && tfa === t) { msg('tfa', '❌ ' + authErrorText(e) + ' पुन्हा प्रयत्न होत आहे...'); t.poll = setTimeout(() => tfaFinish(t, link), 3000); return; }
    tfaStop(); msg('tfa', '❌ ' + authErrorText(e) + ' नवीन कोड आणि लिंक मागा.');
  }
}
function resumeTfa() {   // पेज रीलोड झाल्यावर pending कोड परत दाखवतो
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(TFA_KEY) || 'null'); } catch (e) {}
  if (!s || !/^[a-z0-9]{24}$/.test(s.rid) || !/^\d{4}$/.test(s.code) || !(+s.created)) return;
  const t = { rid: s.rid, code: s.code, created: +s.created, offset: +s.offset || 0 };
  if (tfaLeft(t) <= 0) { tfaForget(); return; }
  show('tfaView'); tfaRun(t);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && tfa && !tfa.finishing) { clearTimeout(tfa.poll); tfaPoll(tfa); } });   // Gmail वरून परत आल्यावर लगेच तपासा
$('linkCancel').onclick = () => { tfaStop(); msg('tfa', '', 'रद्द केले.'); };
$('linkBtn').onclick = async () => {
  const btn = $('linkBtn'); msg('tfa'); tfaStop(); btn.disabled = true;
  const rid = randRid(), code = randCode();
  try {
    const put = await rtdb(`login_requests/${rid}`, 'PUT', { code, createdAt: { '.sv': 'timestamp' }, tries: 0 });
    const created = put && typeof put.createdAt === 'number' ? put.createdAt : Date.now();
    await sendAuthLink('signin', rid);
    tfaRun({ rid, code, created, offset: created - Date.now() });
    msg('tfa', '', '✅ लिंक Gmail वर पाठवली. ती उघडून इथला कोड तिथे टाका. Spam फोल्डरही तपासा.');
    let left = 60; btn.textContent = `नवीन कोड पाठवा (${left}s)`;
    cooldown = setInterval(() => {   // वारंवार ईमेल मर्यादा टाळण्यासाठी 60s थांबा
      if (--left > 0) { btn.textContent = `नवीन कोड पाठवा (${left}s)`; return; }
      clearInterval(cooldown); btn.disabled = false; btn.textContent = '🔁 नवीन कोड + लिंक पाठवा';
    }, 1000);
  } catch (e) {
    btn.disabled = false;
    msg('tfa', e.http ? `❌ Database ${e.message}. database.rules.json Publish करा.` : '❌ ' + authErrorText(e));
  }
};

/* ---- 2FA: Password + TOTP ---- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32ToBytes(s) {
  let bits = 0, val = 0; const out = [];
  for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, '')) { val = ((val << 5) | B32.indexOf(ch)) & 0xffff; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}
async function totpAt(secret, step) {
  const buf = new DataView(new ArrayBuffer(8)); buf.setUint32(4, step);
  const key = await crypto.subtle.importKey('raw', base32ToBytes(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, buf.buffer)), o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
async function secretRequest(user, method, body) {
  const url = `${firebaseConfig.databaseURL}/owner_security/totp_secret.json?auth=${encodeURIComponent(await user.getIdToken())}`;
  return (await fbOk(await fetch(url, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000) }))).json();
}
async function startTotp(reset) {
  msg('tfa');
  const password = $('totpPass').value;
  try {
    const session = await withPassword(password, () => verifierSignIn(password));
    let secret = reset ? null : await secretRequest(session.user, 'GET');
    const isNew = !secret;
    if (isNew) secret = [...crypto.getRandomValues(new Uint8Array(32))].map(b => B32[b % 32]).join('');
    totp = { secret, isNew, password, session };
    $('totpPassForm').hidden = true; $('totpCodeForm').hidden = false;
    $('totpSetup').hidden = !isNew; $('totpKey').textContent = isNew ? secret : '';
    $('totpCode').value = ''; $('totpCode').focus();
  } catch (e) { msg('tfa', e.http ? `❌ Database ${e.message}. database.rules.json लावा.` : (e.message || authErrorText(e))); }
}
$('totpPassForm').onsubmit = e => { e.preventDefault(); busy(e.submitter, () => startTotp(false)); };
$('totpReset').onclick = () => { if (confirm('जुनी Authenticator की काढून नवीन तयार करायची?')) busy($('totpReset'), () => startTotp(true)); };
$('totpCodeForm').onsubmit = e => {
  e.preventDefault();
  busy(e.submitter, async () => {
    if (!totp) return;
    const code = $('totpCode').value.replace(/\D/g, ''), now = Math.floor(Date.now() / 30000);
    const valid = await Promise.all([-1, 0, 1].map(d => totpAt(totp.secret, now + d)));
    if (!valid.includes(code)) { msg('tfa', '❌ चुकीचा कोड. ताजा कोड टाका आणि फोनची वेळ Auto ठेवा.'); return; }
    try {
      if (totp.isNew) await secretRequest(totp.session.user, 'PUT', totp.secret); // कोड जुळल्यावरच की सेव्ह
      await totp.session.signOut();
      await persistenceReady;
      await firebase.auth().signInWithEmailAndPassword(ALLOWED_EMAIL, totp.password);
    } catch (err) { msg('tfa', '❌ ' + (err.http ? err.message : authErrorText(err))); }
  });
};

/* ---- Face Authentication: आपोआप scan, match >= 70% → Firebase sign-in यशस्वी झाल्यावरच प्रवेश ---- */
const chip = t => { $('chip').textContent = t; };
const isAuthErr = e => e && typeof e.code === 'string' && e.code.startsWith('auth/');
faceCam.onLost = () => { chip(FM.stopped); $('rescan').hidden = false; msg('face', '❌ ' + FM.lost); };
async function scanAndLogin() {
  msg('face'); $('rescan').hidden = true;
  try {
    const saved = await faceLoad();
    if (!saved || !saved.descriptors || !saved.password) { chip(saved ? FM.unreadable : FM.noSaved); return; }
    const run = await faceStart($('video'), chip);
    if (run === null) return;
    const result = await faceVerify(run, saved, chip);
    if (result === null) return;
    faceStop();
    if (result !== 'match') { chip(FM.stopped); $('rescan').hidden = false; msg('face', FM.noMatch); return; }
    chip(FM.verified(faceVerify.lastPercent));
    await persistenceReady;
    if (!isOwner(firebase.auth().currentUser)) await firebase.auth().signInWithEmailAndPassword(ALLOWED_EMAIL, saved.password);
    goDashboard();
  } catch (e) {
    faceStop(); $('rescan').hidden = false; chip(FM.stopped);
    msg('face', '❌ ' + (isAuthErr(e) ? authErrorText(e) + (['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(e.code) ? FM.reenroll : '') : e.message));
  }
}
$('openFace').onclick = () => { show('faceView'); scanAndLogin(); };
$('rescan').onclick = scanAndLogin;
document.querySelectorAll('.back').forEach(b => { b.onclick = () => show('mainView'); });

(function start() {
  if (!FIREBASE_OK) { showSdkError(); return; }
  // जुनी email link index.html वर आली तर योग्य पेजवर पाठवा
  if (new URLSearchParams(location.search).has('oobCode')) { location.replace('auth-action.html' + location.search); return; }
  $('email').value = ALLOWED_EMAIL;
  let first = true;
  firebase.auth().onAuthStateChanged(async user => {
    if (user && !isOwner(user)) { await firebase.auth().signOut(); return; }
    if (user) { goDashboard(); return; }
    if (!first) return;
    first = false; $('loginCard').hidden = false; resumeTfa();
  });
})();

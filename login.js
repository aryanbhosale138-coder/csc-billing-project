/* Login पेज: Password, 2FA, Face, Google. प्रत्येक पद्धत स्वतंत्र. */
'use strict';
const FACE_LIB = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js';
const FACE_MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';
const MATCH_DISTANCE = 0.47;   // कमी = जास्त कडक
const setupFace = new URLSearchParams(location.search).get('face') === 'setup';
let stream = null, scanRun = 0, totp = null;

function msg(prefix, err = '', ok = '') { $(prefix + 'Err').textContent = err; $(prefix + 'Ok').textContent = ok; }
function show(view) {
  stopCamera(); totp = null;
  ['mainView', 'tfaView', 'faceView'].forEach(v => { $(v).hidden = v !== view; });
  $('totpCodeForm').hidden = true; $('totpPassForm').hidden = false;
  ['pass', 'totpPass', 'facePass', 'totpCode'].forEach(i => { $(i).value = ''; });
  msg('main'); msg('tfa'); msg('face');
}
async function busy(btn, task) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = '⏳ थांबा...';
  try { await task(); } finally { btn.disabled = false; btn.textContent = label; }
}
const goDashboard = () => location.replace('dashboard.html');

/* ---- Password (फक्त चुकीच्या पासवर्डवर लॉक; इतर पद्धती चालू राहतात) ---- */
const lockLeft = () => Math.max(0, (+localStorage.getItem('csc_lock_until_ts_v1') || 0) - Date.now());
async function withPassword(password, action) {
  if (!password) throw new Error('⚠️ Password टाका.');
  if (lockLeft()) throw new Error(`🔒 Password ${Math.ceil(lockLeft() / 60000)} मिनिटे लॉक आहे. Email Link किंवा Google वापरा.`);
  try {
    const out = await action();
    localStorage.removeItem('csc_failed_login_count_v2');
    return out;
  } catch (e) {
    if (!['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(e.code)) throw new Error('❌ ' + authErrorText(e));
    const n = (+localStorage.getItem('csc_failed_login_count_v2') || 0) + 1;
    if (n >= 5) { localStorage.setItem('csc_lock_until_ts_v1', Date.now() + LINK_TTL_MS); localStorage.removeItem('csc_failed_login_count_v2'); throw new Error('🚨 5 वेळा चुकीचा Password. 15 मिनिटे लॉक. Email Link किंवा Google वापरा.'); }
    localStorage.setItem('csc_failed_login_count_v2', n);
    throw new Error(`❌ चुकीचा Password (${n}/5)`);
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
$('forgotBtn').onclick = () => busy($('forgotBtn'), async () => {
  msg('main');
  try { await sendAuthLink('reset'); msg('main', '', '✅ Reset लिंक Gmail वर पाठवली (15 मिनिटे वैध). Spam फोल्डरही तपासा.'); }
  catch (e) { msg('main', '❌ ' + authErrorText(e)); }
});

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

/* ---- 2FA: Email link ---- */
$('open2fa').onclick = () => show('tfaView');
$('linkBtn').onclick = async () => {
  const btn = $('linkBtn'); btn.disabled = true; msg('tfa');
  try {
    await sendAuthLink('signin');
    msg('tfa', '', '✅ लिंक पाठवली. 15 मिनिटांत उघडून Authenticate दाबा.');
    let left = 60;
    const timer = setInterval(() => { btn.textContent = `Reset Link (${--left}s)`; if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = '🔁 Reset Link (नवीन पाठवा)'; } }, 1000);
  } catch (e) { btn.disabled = false; msg('tfa', '❌ ' + authErrorText(e)); }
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

/* ---- Face (face-api) ---- */
let libPromise = null;
function loadFaceLib() {
  if (!libPromise) libPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = FACE_LIB;
    s.onload = resolve; s.onerror = () => reject(new Error('face library load झाली नाही'));
    document.head.appendChild(s);
  }).then(() => Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODELS),
    faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODELS),
    faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODELS)
  ])).catch(e => { libPromise = null; throw e; });
  return libPromise;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const detectFace = () => faceapi.detectSingleFace($('video'), new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks().withFaceDescriptor();
function eyeOpen(pts) {
  const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  return (d(1, 5) + d(2, 4)) / (2 * d(0, 3));
}
function stopCamera() {
  scanRun++;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; $('video').srcObject = null;
}
async function startCamera() {
  stopCamera();
  const run = scanRun;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('कॅमेरा उपलब्ध नाही (https आवश्यक).');
  $('chip').textContent = '⏳ Face models load होत आहेत...';
  await loadFaceLib();
  if (run !== scanRun) return null;
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
    .catch(() => { throw new Error('कॅमेरा परवानगी द्या.'); });
  if (run !== scanRun) { s.getTracks().forEach(t => t.stop()); return null; }
  stream = s; $('video').srcObject = s; await $('video').play();
  return run;
}
async function readFace() {
  const box = await idb('readonly', st => st.get('face'));
  if (!box) return null;
  try { return JSON.parse(await openBytes(box)); } catch (e) { return null; }
}
/* जुळताच (आणि डोळे मिचकावताच) आपोआप login */
async function scanAndLogin() {
  msg('face'); $('rescan').hidden = true;
  const saved = await readFace();
  try {
    const run = await startCamera();
    if (run === null) return;
    if (!saved) { $('chip').textContent = 'या डिव्हाइसवर Face सेव्ह नाही. खाली Password टाकून सेव्ह करा.'; return; }
    const known = saved.descriptors.map(d => Float32Array.from(d));
    let hits = 0, misses = 0, maxEye = 0, closed = false, blinked = false;
    const reset = () => { hits = 0; maxEye = 0; closed = false; blinked = false; };
    const end = Date.now() + 30000;
    while (run === scanRun && Date.now() < end) {
      const f = await detectFace();
      if (run !== scanRun) return;
      if (!f) { if (++misses >= 3) reset(); $('chip').textContent = '🎯 चेहरा कॅमेऱ्यासमोर धरा'; }
      else {
        misses = 0;
        const dist = Math.min(...known.map(k => faceapi.euclideanDistance(k, f.descriptor)));
        if (dist > 0.6) { reset(); $('chip').textContent = '❌ चेहरा जुळत नाही'; }
        else {
          const eye = (eyeOpen(f.landmarks.getLeftEye()) + eyeOpen(f.landmarks.getRightEye())) / 2;
          maxEye = Math.max(maxEye, eye);
          if (eye < maxEye * 0.75) closed = true; else if (closed && eye > maxEye * 0.85) blinked = true;
          if (dist <= MATCH_DISTANCE) hits++;
          $('chip').textContent = blinked ? '✅ तपासत आहे...' : '👁️ डोळे अर्धा सेकंद मिटा आणि उघडा';
          if (blinked && hits >= 3 && dist <= MATCH_DISTANCE) {
            stopCamera(); $('chip').textContent = '✅ Face Verified. Login होत आहे...';
            await persistenceReady;
            if (!isOwner(firebase.auth().currentUser)) await firebase.auth().signInWithEmailAndPassword(ALLOWED_EMAIL, saved.password);
            goDashboard(); return;
          }
        }
      }
      await sleep(80);
    }
    if (run === scanRun) { stopCamera(); $('chip').textContent = 'Scan थांबले'; $('rescan').hidden = false; msg('face', '❌ ओळख पटली नाही. चांगल्या प्रकाशात पुन्हा प्रयत्न करा.'); }
  } catch (e) {
    stopCamera(); $('rescan').hidden = false; $('chip').textContent = 'Scan थांबले';
    msg('face', '❌ ' + (e.code ? authErrorText(e) + ' Password बदलला असेल तर Face पुन्हा सेव्ह करा.' : e.message));
  }
}
$('openFace').onclick = () => { show('faceView'); scanAndLogin(); };
$('rescan').onclick = scanAndLogin;
$('enrollBtn').onclick = () => busy($('enrollBtn'), async () => {
  msg('face');
  const password = $('facePass').value;
  try {
    const session = await withPassword(password, () => verifierSignIn(password));
    await session.signOut();
    const run = await startCamera();
    if (run === null) return;
    const descriptors = [], end = Date.now() + 20000;
    while (run === scanRun && descriptors.length < 5 && Date.now() < end) {
      const f = await detectFace();
      if (f && f.detection.score > 0.6) descriptors.push(Array.from(f.descriptor));
      $('chip').textContent = `📸 सरळ पाहा... ${descriptors.length}/5`;
      await sleep(300);
    }
    if (run !== scanRun) return;
    stopCamera();
    if (descriptors.length < 5) throw new Error('चेहरा स्पष्ट दिसला नाही. पुन्हा प्रयत्न करा.');
    const box = await sealBytes(JSON.stringify({ descriptors, password, savedAt: Date.now() }));
    await idb('readwrite', st => st.put(box, 'face'));
    $('facePass').value = ''; $('chip').textContent = '✅ Face सेव्ह झाला'; $('rescan').hidden = false;
    msg('face', '', '✅ Face सेव्ह झाला. पुढच्या वेळी Face Authentication दाबताच login होईल.');
  } catch (e) { stopCamera(); msg('face', e.code ? authErrorText(e) : e.message); }
});
$('removeFace').onclick = () => busy($('removeFace'), async () => {
  msg('face');
  try {
    const session = await withPassword($('facePass').value, () => verifierSignIn($('facePass').value));
    await session.signOut();
    await idb('readwrite', st => st.delete('face'));
    stopCamera(); $('facePass').value = ''; $('chip').textContent = 'Face काढला'; msg('face', '', '🗑️ Saved Face काढला.');
  } catch (e) { msg('face', e.message); }
});

document.querySelectorAll('.back').forEach(b => { b.onclick = () => { if (isOwner(firebase.auth().currentUser)) goDashboard(); else show('mainView'); }; });
window.addEventListener('pagehide', stopCamera);

(function start() {
  if (!FIREBASE_OK) { showSdkError(); return; }
  // जुनी email link index.html वर आली तर योग्य पेजवर पाठवा
  if (new URLSearchParams(location.search).has('oobCode')) { location.replace('auth-action.html' + location.search); return; }
  $('email').value = ALLOWED_EMAIL;
  let first = true;
  firebase.auth().onAuthStateChanged(async user => {
    if (user && !isOwner(user)) { await firebase.auth().signOut(); return; }
    if (user && !setupFace) { goDashboard(); return; }
    if (!first) return;
    first = false; $('loginCard').hidden = false;
    if (setupFace) { show('faceView'); $('chip').textContent = 'Password टाकून Save / Replace Face दाबा'; }
  });
})();

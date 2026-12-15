/* Face helpers: कॅमेरा, face-api, match % (login साठी auto-scan; dashboard साठी enroll). app.js नंतर लोड करा. */
'use strict';
const FACE_LIB = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.js';
const FACE_MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';
const MATCH_PERCENT = 70;       // 70% किंवा जास्त = login
const REQUIRE_BLINK = false;    // true केल्यास login साठी डोळे मिचकावणे (photo विरोधी) सक्तीचे
const SAMPLE_COUNT = 5;
/* distance → टक्केवारी: 0 = 100%, 0.45 = 70% (face-api वर कडक पण वापरण्यायोग्य), 0.6 = 60% */
const distToPercent = d => Math.max(0, Math.min(100, 100 - d * (30 / 0.45)));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const FACE_MSG = {
  mr: {
    loading: '⏳ Face models load होत आहेत...', starting: '📷 कॅमेरा सुरू होत आहे...',
    noFace: '🎯 चेहरा कॅमेऱ्यासमोर धरा', match: p => `🔍 Match: ${p}%`, low: p => `❌ चेहरा जुळत नाही (${p}%)`,
    blink: p => `✅ Match ${p}% • 👁️ आता डोळे मिचकावा`, verified: p => `✅ Face Verified (${p}%). Login होत आहे...`,
    stopped: 'Scan थांबले', noMatch: '❌ ओळख पटली नाही (70% पेक्षा कमी). चांगल्या प्रकाशात पुन्हा प्रयत्न करा.',
    noSaved: 'या डिव्हाइसवर Face सेव्ह नाही. दुसऱ्या पद्धतीने login करा, मग Dashboard → Face Login Setup मध्ये Face सेव्ह करा.',
    unreadable: 'सेव्ह केलेला Face वाचता आला नाही. दुसऱ्या पद्धतीने login करून Dashboard मध्ये Face पुन्हा सेव्ह करा.',
    reenroll: ' Password बदलला असेल तर दुसऱ्या पद्धतीने login करून Dashboard मध्ये Face पुन्हा सेव्ह करा.',
    insecure: 'कॅमेऱ्यासाठी https (किंवा localhost) वेबसाइट आवश्यक आहे.',
    unsupported: 'हा browser कॅमेरा सपोर्ट करत नाही. Chrome / Safari अपडेट करा.',
    denied: 'कॅमेरा परवानगी नाकारली आहे. Address bar मधील 🔒 / कॅमेरा आयकॉनवर क्लिक करून Camera "Allow" करा आणि पुन्हा Scan करा.',
    nodevice: 'कॅमेरा सापडला नाही. कॅमेरा जोडलेला आहे का तपासा.',
    busy: 'कॅमेरा दुसऱ्या अ‍ॅप/टॅबमध्ये वापरात आहे. ते बंद करून पुन्हा प्रयत्न करा.',
    blank: 'कॅमेरा सुरू झाला पण चित्र येत नाही (काळी स्क्रीन). इतर कॅमेरा-अ‍ॅप बंद करून पुन्हा Scan करा.',
    lib: 'Face models load झाले नाहीत. इंटरनेट तपासून पुन्हा प्रयत्न करा.',
    lost: 'कॅमेरा बंद झाला. पुन्हा Scan करा.', engine: 'Face तपासणीत अडचण आली. पेज रिफ्रेश करून पुन्हा प्रयत्न करा.'
  },
  en: {
    loading: '⏳ Loading face models...', starting: '📷 Starting camera...',
    noFace: '🎯 Hold your face in front of the camera', match: p => `🔍 Match: ${p}%`, low: p => `❌ Face does not match (${p}%)`,
    blink: p => `✅ Match ${p}% • 👁️ Now blink`, verified: p => `✅ Face verified (${p}%).`,
    stopped: 'Scan stopped', noMatch: '❌ Not recognised (below 70%). Try again in good light.',
    noSaved: 'No face saved on this device.', unreadable: 'The saved face could not be read. Please save it again.', reenroll: '',
    insecure: 'Camera needs an https (or localhost) site.',
    unsupported: 'This browser does not support the camera. Update Chrome / Safari.',
    denied: 'Camera permission denied. Click the 🔒 / camera icon in the address bar, set Camera to "Allow", then try again.',
    nodevice: 'No camera found. Check that a camera is connected.',
    busy: 'The camera is in use by another app/tab. Close it and try again.',
    blank: 'Camera started but shows no picture (black screen). Close other camera apps and try again.',
    lib: 'Face models failed to load. Check your internet and try again.',
    lost: 'Camera stopped. Try again.', engine: 'Face check failed. Refresh the page and try again.'
  }
};
const FM = FACE_MSG[IS_MR ? 'mr' : 'en'];
const faceErr = code => { const e = new Error(FM[code] || code); e.faceCode = code; return e; };

const faceCam = { stream: null, run: 0, video: null, onLost: null };
function faceStop() {
  faceCam.run++;
  if (faceCam.stream) faceCam.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
  faceCam.stream = null;
  if (faceCam.video) { try { faceCam.video.pause(); } catch (e) {} faceCam.video.srcObject = null; }
}
/* टॅब background ला गेला तर कॅमेरा बंद (काळी/फ्रीझ स्क्रीन टाळण्यासाठी) */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && faceCam.stream) { faceStop(); if (faceCam.onLost) faceCam.onLost(); }
});
window.addEventListener('pagehide', faceStop);

let faceLibPromise = null;
function faceLoadLib() {
  if (!faceLibPromise) faceLibPromise = new Promise((resolve, reject) => {
    if (typeof faceapi !== 'undefined') { resolve(); return; }
    const s = document.createElement('script'); s.src = FACE_LIB;
    s.onload = resolve; s.onerror = () => reject(faceErr('lib'));
    document.head.appendChild(s);
  }).then(() => Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODELS),
    faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODELS),
    faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODELS)
  ])).catch(e => { faceLibPromise = null; throw e.faceCode ? e : faceErr('lib'); });
  return faceLibPromise;
}
function mapCamError(e) {
  const n = (e && e.name) || '';
  if (/NotAllowed|PermissionDenied|Security/.test(n)) return faceErr('denied');
  if (/NotFound|DevicesNotFound/.test(n)) return faceErr('nodevice');
  if (/NotReadable|TrackStart|Abort/.test(n)) return faceErr('busy');
  return new Error((IS_MR ? 'कॅमेरा त्रुटी: ' : 'Camera error: ') + (n || (e && e.message) || 'unknown'));
}
/* कॅमेरा सुरू करतो; खरी फ्रेम येईपर्यंत थांबतो (काळी स्क्रीन टाळतो). रद्द झाल्यास null. */
async function faceStart(video, chip) {
  faceStop();
  const run = faceCam.run;
  faceCam.video = video;
  if (!window.isSecureContext) throw faceErr('insecure');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw faceErr('unsupported');
  chip(FM.loading);
  await faceLoadLib();
  if (run !== faceCam.run) return null;
  chip(FM.starting);
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  } catch (e1) {
    if (!/Overconstrained|ConstraintNotSatisfied|NotFound/.test((e1 && e1.name) || '')) throw mapCamError(e1);
    try { s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); } catch (e2) { throw mapCamError(e2); }
  }
  if (run !== faceCam.run) { s.getTracks().forEach(t => t.stop()); return null; }
  faceCam.stream = s;
  s.getVideoTracks().forEach(t => { t.onended = () => { if (run === faceCam.run) { faceStop(); if (faceCam.onLost) faceCam.onLost(); } }; });
  video.srcObject = s;
  // play() कधी कधी कधीच resolve होत नाही (फ्रेम न आल्यास); play + फ्रेमची वाट मिळून जास्तीत जास्त 6 सेकंद
  const t0 = Date.now();
  let playFailed = false;
  await Promise.race([video.play().catch(e => { if (e && e.name !== 'AbortError') playFailed = true; }), sleep(6000)]);
  if (run !== faceCam.run) return null;
  if (playFailed) { faceStop(); throw faceErr('blank'); }
  while (run === faceCam.run && (video.videoWidth === 0 || video.readyState < 2) && Date.now() - t0 < 6000) await sleep(100);
  if (run !== faceCam.run) return null;
  if (video.videoWidth === 0) { faceStop(); throw faceErr('blank'); }
  return run;
}

const faceDetect = video => faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks().withFaceDescriptor();
function eyeOpen(pts) {
  const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
  return (d(1, 5) + d(2, 4)) / (2 * d(0, 3));
}
/* detection मध्ये तात्पुरती चूक झाली तर पुन्हा प्रयत्न; सलग 5 चुका झाल्यास थांबतो */
let faceDetectErrors = 0;
async function safeDetect(run) {
  try { const f = await faceDetect(faceCam.video); faceDetectErrors = 0; return f; }
  catch (e) { if (run !== faceCam.run) return null; if (++faceDetectErrors >= 5) { faceDetectErrors = 0; throw faceErr('engine'); } return null; }
}

/* Dashboard: Face चे नमुने गोळा करतो. रद्द झाल्यास null, वेळ संपल्यास कमी नमुने. */
async function faceCollect(run, count, chip, label) {
  const out = [], end = Date.now() + 40000;
  while (run === faceCam.run && out.length < count && Date.now() < end) {
    const f = await safeDetect(run);
    if (run !== faceCam.run) return null;
    if (f && f.detection.score > 0.6) { out.push(Array.from(f.descriptor)); chip(label(out.length, count)); await sleep(600); }
    else { chip(FM.noFace); await sleep(200); }
  }
  return out;
}

/* Login: आपोआप scan. परत: 'match' | 'timeout' | null (रद्द). */
async function faceVerify(run, saved, chip, timeoutMs = 30000) {
  const known = saved.descriptors.map(d => Float32Array.from(d));
  let hits = 0, misses = 0, maxEye = 0, closed = false, blinked = false;
  const end = Date.now() + timeoutMs;
  while (run === faceCam.run && Date.now() < end) {
    const f = await safeDetect(run);
    if (run !== faceCam.run) return null;
    if (!f) { if (++misses >= 3) { hits = 0; maxEye = 0; closed = false; blinked = false; } chip(FM.noFace); }
    else {
      misses = 0;
      const pct = Math.floor(distToPercent(Math.min(...known.map(k => faceapi.euclideanDistance(k, f.descriptor)))) * 10) / 10;
      const shown = Math.floor(pct);
      if (pct < MATCH_PERCENT) { hits = 0; maxEye = 0; closed = false; blinked = false; chip(FM.low(shown)); }
      else {
        hits++;
        if (REQUIRE_BLINK) {
          const eye = (eyeOpen(f.landmarks.getLeftEye()) + eyeOpen(f.landmarks.getRightEye())) / 2;
          maxEye = Math.max(maxEye, eye);
          if (eye < maxEye * 0.75) closed = true; else if (closed && eye > maxEye * 0.85) blinked = true;
        }
        chip(REQUIRE_BLINK && !blinked ? FM.blink(shown) : FM.match(shown));
        if (hits >= 4 && (!REQUIRE_BLINK || blinked)) { faceVerify.lastPercent = shown; return 'match'; }
      }
    }
    await sleep(80);
  }
  return run === faceCam.run ? 'timeout' : null;
}

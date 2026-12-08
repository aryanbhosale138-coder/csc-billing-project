# Digital Seva Kendra — ऑडिट, फिक्स आणि सेटअप

## आधी हे करा (सुरक्षा)
जुन्या कोडने "Save Face" करताना तुमचा **पासवर्ड** Firebase मध्ये `owner_security/biometric` येथे अशा किल्लीने ठेवला होता, जी source code वाचणारा कोणीही तयार करू शकतो. तो login शिवाय वाचला जात होता.
Database rules सार्वजनिक असतील तर पासवर्ड उघड होऊ शकतो. (तुमचे rules आणि database मी तपासलेले नाहीत.)

1. Firebase Console → Realtime Database → `owner_security/biometric` आणि `security_alerts` डिलीट करा.
2. Rules मध्ये `database.rules.json` मधील मजकूर टाकून Publish करा. या database मध्ये इतर अ‍ॅपचा डेटा असेल तर rules एकत्र करा.
3. पासवर्ड बदला (हा पासवर्ड इतरत्र वापरला असेल तर तिथेही).

## डिप्लॉय
1. ZIP मधील सर्व `.html`, `.js` (`app.js`, `login.js`, **`face.js`**), `.css` फाईल्स एकाच फोल्डरमध्ये अपलोड करा. जुन्या `create-bill.htm` आणि मोठी एकत्रित फाईल काढा.
2. https वरच चालवा. फाईल थेट उघडल्यास (file://) login आणि कॅमेरा चालत नाही; कॅमेऱ्यासाठी https किंवा localhost आवश्यक.
3. Authentication → Sign-in method: Email/Password, **Email link (passwordless)**, Google चालू करा.
4. Authentication → Settings → Authorized domains: तुमचा वेबसाइट domain जोडा.
5. Authentication → Templates → **Customize action URL**: `https://तुमची-साइट/auth-action.html`. हे न केल्यास Forgot Password लिंक Firebase च्या पेजवर जाईल आणि 15 मिनिटांची मुदत लागू होणार नाही.
6. प्रत्येक डिव्हाइसवर एकदा Face पुन्हा सेव्ह करा.

## सापडलेले बग आणि फिक्स
| # | समस्या | फिक्स |
|---|---|---|
| 1 | फाईल `create-bill.htm`, लिंक्स `create-bill.html` → 404 | नाव `create-bill.html` |
| 2 | Login आणि Dashboard एकाच फाईलमध्ये | स्वतंत्र `index.html`, `dashboard.html` |
| 3 | पेजेस फक्त localStorage flag वर विश्वास ठेवत | प्रत्येक protected पेजवर `onAuthStateChanged` |
| 4 | 30 मिनिटे idle, F12, window size यामुळे आपोआप logout | काढले; फक्त Logout बटणाने बाहेर |
| 5 | Browser update झाल्यावर encryption key बदलून local डेटा (न sync झालेली बिले धरून) डिलीट होई | कायमची device key; जुना डेटा migrate; वाचता न आल्यास डिलीट नाही |
| 6 | 2FA साठी आधी पासवर्ड लागे → पासवर्ड विसरल्यास अडकणे | Email Authenticate Link पासवर्डशिवाय |
| 7 | Authenticator key कोड तपासण्याआधीच सेव्ह होई; Cancel केल्यास की पुन्हा दिसत नसे | कोड जुळल्यावरच सेव्ह |
| 8 | Email link पेज उघडताच आपोआप वापरली जाई; error दिसत नसे; मुदत नव्हती | `auth-action.html`: Authenticate, Cancel, Reset Link, 15 मिनिटे |
| 9 | Face "ओळख" म्हणजे 32×32 pixel तुलना | face-api descriptors + डोळे मिचकावणे; जुळताच login |
| 10 | Face login नंतर Firebase sign-in अयशस्वी झाले तरी आत सोडले जाई → sync बंद | Firebase sign-in झाल्यावरच प्रवेश |
| 11 | Network error सुद्धा "चुकीचा पासवर्ड" मोजले जाई | फक्त चुकीचा पासवर्ड मोजतो |
| 12 | बिल सेव्ह करून लगेच पेज बदलल्यास local write राहून जाऊ शके | पेज बदलण्याआधी write पूर्ण |
| 13 | Editor cloud साठी थांबे; तोपर्यंत टाइप केलेले पुसले जाऊ शके | आधी local डेटा, मग background sync |
| 14 | दुसरे बिल उघडल्यास unsaved बिल हरवे | सेव्ह करायचे का विचारतो |
| 15 | Network नंतर WhatsApp share / popup browser अडवे | share आधी network ची वाट नाही; अडल्यास "WhatsApp उघडा" बटण |
| 16 | Share Cancel केले तरी download आणि WhatsApp उघडे | Cancel म्हणजे थांबा |
| 17 | Mic परवानगी नाकारल्यास voice पुन्हा पुन्हा सुरू होई | थांबून कारण दाखवतो |
| 18 | Pending sync काही पेजवरच होई | सर्व सूची/बिल पेजवर एकच सामायिक sync (`app.js`) |
| 19 | Dashboard मजकूर मिश्र भाषेत | Dashboard इंग्रजीत |
| 20 | Scan Face / Save Face मुख्य login पेजवर होते | Face सेव्ह/बदला/काढा आता फक्त **dashboard.html → Face Login Setup** मध्ये. Login पेजवर फक्त Face Authentication (आपोआप scan) |
| 21 | Face सेव्ह/बदलताना पासवर्ड पडताळणी login पेजवरच; Dashboard मध्ये नव्हती | Dashboard मध्ये Save/Replace साठी पासवर्ड पडताळणी (चालू सेशन न बदलता, वेगळ्या memory-only Firebase instance ने). Password पेजवर कुठेही दिसत नाही, input लगेच रिकामा |
| 22 | Face जुळणी distance (0.47) + डोळे मिचकावणे सक्तीचे; टक्केवारी दिसत नव्हती | **Match %** थेट दिसतो; **70% किंवा जास्त** सलग 4 फ्रेम्स → थेट login (क्लिक/मिचकावणे नाही). मिचकावणे हवे असल्यास `face.js` मध्ये `REQUIRE_BLINK = true` |
| 23 | कॅमेरा त्रुटी सर्व "परवानगी द्या" म्हणून दाखवल्या जात; काळी स्क्रीन ओळखली जात नव्हती; `play()` अडकल्यास पेज थांबे | परवानगी नाकारली / कॅमेरा नाही / दुसऱ्या अ‍ॅपमध्ये वापरात / काळी स्क्रीन (6 सेकंदांत खरी फ्रेम न आल्यास) / http असल्यास – प्रत्येकाचा वेगळा मराठी संदेश + **पुन्हा Scan** बटण. Constraint फेल झाल्यास साधा `video:true` fallback. टॅब background गेला किंवा कॅमेरा बंद झाला तर आपोआप थांबतो |
| 24 | Face जुळल्यावर login पेज दोनदा dashboard वर navigate करी (ERR_ABORTED) | एकदाच navigate |
| 25 | Password Reset नंतर सेव्ह केलेला Face डिलीट होई → पुन्हा सेव्ह करावा लागे | Reset नंतर त्याच डिव्हाइसवर Face मधील पासवर्ड आपोआप नवीन पासवर्डने अपडेट (Face पुन्हा सेव्ह न करता चालतो) |
| 26 | Reset मध्ये पासवर्ड बदलल्यावर आपोआप sign-in फेल झाल्यास "error" दिसे, पण लिंक आधीच वापरली गेलेली | "नवीन Password सेव्ह झाला, Login पेजवरून login करा" असा स्पष्ट संदेश |
| 27 | दुसऱ्या डिव्हाइसची घड्याळ थोडी मागे/पुढे असल्यास वैध लिंक expired दिसे (फक्त +2 मिनिटे सवलत) | ±5 मिनिटे फरक चालतो; भविष्यातील (>5 मिनिटे) किंवा नसलेला `ts` = अवैध |
| 28 | 5 चुकीच्या पासवर्डनंतर प्रोग्रामची स्वतःची 15 मिनिटांची लॉक होती | **काढली** (तुमची अट: फक्त लिंकलाच 15 मिनिटे, प्रोग्राममध्ये वेगळी मुदत नाही). ब्रूट-फोर्स रोखणे Firebase चे `too-many-requests` करते; 3 चुकांनंतर Forgot Password / Email Link / Google सुचवतो |
| 29 | Forgot Password वारंवार दाबून ईमेल मर्यादा संपे | बटण 30 सेकंद disable |

काढलेली वैशिष्ट्ये: DevTools lock, right-click block, idle lock, "Privacy Shield" चा overlay (blur ठेवले आहे), सार्वजनिक security alert banner, 5 चुकांनंतरचा आपोआप reset email, 5 चुकांनंतरची 15 मिनिटांची password लॉक.

## मर्यादा (महत्त्वाच्या)
- **Email link:** Firebase Spark (free) प्लॅनवर दिवसाला फक्त **5** sign-in लिंक्स. ([Firebase limits](https://firebase.google.com/docs/auth/limits))
- **15 मिनिटे** ही तपासणी वेबपेजवर होते. Firebase ची मूळ लिंक त्यानंतरही तांत्रिकदृष्ट्या वैध राहू शकते. कडक अंमलबजावणीसाठी server (Cloud Functions) लागेल.
- **2FA:** प्रत्येक login पद्धत स्वतंत्र असल्याने ही सक्तीची दुसरी पायरी नाही. Email link हा पर्यायी login आहे, आणि Authenticator तपासणी browser मध्ये होते. खऱ्या सक्तीच्या 2FA साठी Firebase Identity Platform MFA लागेल.
- **Face:** Face डेटा (128-अंकी descriptors, फोटो नाही) आणि पासवर्ड या डिव्हाइसवर IndexedDB मध्ये AES-GCM ने encrypted राहतात (key export करता येत नाही). Firebase मध्ये फक्त sign-in होते; face डेटा server वर जात नाही. 70% मिळवण्यासाठी distance ≤ 0.45 लागते. चेहरा 70% सुद्धा जुळला तरी फोटो/व्हिडिओ ओळखता येत नाही (मिचकावणे बंद आहे). तुम्हाला photo विरोधी संरक्षण हवे असेल तर `REQUIRE_BLINK = true` करा. डिव्हाइस हातात असलेला जाणकार व्यक्ती किंवा तुमचा व्हिडिओ याला फसवू शकतो. सामायिक कॉम्प्युटरवर वापरू नका.
- Google किंवा Email link login नंतर जुना पासवर्ड चालेनासा झाल्यास "Forgot Password" ने नवीन ठेवा.

## काय तपासले
Chromium (Playwright, खोटा कॅमेरा) मध्ये **सिम्युलेटेड** Firebase आणि face-api वापरून **51 + 4 चाचण्या पास**:
- Login पेजवर Face सेव्ह/Scan पर्याय नाही; Dashboard मध्ये Face Login Setup आहे; चुकीच्या पासवर्डवर कॅमेरा सुरूच होत नाही; योग्य पासवर्डवर 5 नमुने सेव्ह; साठवलेला डेटा encrypted (plain पासवर्ड नाही).
- Logout नंतर Face Authentication → आपोआप scan → 100% match वर dashboard; 53% वर नकार; सीमा: 69.5% नकार, 70.6% मान्य; चेहरा नसल्यास सूचना.
- कॅमेरा: परवानगी नाकारली / कॅमेरा नाही / वापरात / काळी स्क्रीन – प्रत्येकाचा वेगळा संदेश + पुन्हा Scan.
- Email Authenticate लिंक: वेळेत → Authenticate → dashboard; आपोआप वापरली जात नाही; Cancel/पुन्हा; 16 मिनिटांची = expired + Reset Link (नवीन लिंक + नवीन `ts`); `ts` नसलेली/दूरच्या भविष्यातील = अवैध; ±3 मिनिटे फरक मान्य.
- Forgot Password: reset लिंक जाते, बटण 30 सेकंद थांबते, नवीन पासवर्ड लागू होऊन login होते, Face मधील पासवर्ड अपडेट होतो आणि Face login पुढेही चालतो; expired reset लिंकवर पासवर्ड सेट होत नाही.
- Authenticator (TOTP) login, चुकीचा कोड, Email link send; create-bill / saved-bills सेशन टिकते; logout असल्यास dashboard login वर पाठवतो; जुनी लिंक index वर आल्यास auth-action ला पाठवतो; कोणताही JS error नाही.

**तपासलेले नाही** (डिप्लॉयनंतर स्वतः तपासा): खरे Firebase login आणि खरे ईमेल, Google Sign-In, खरे face-api models (CDN) आणि खरा चेहरा, खरा कॅमेरा चालू असताना match % (प्रकाश/कोनानुसार बदलतो — न जुळल्यास `distToPercent` चा 0.45 बदला), मायक्रोफोन, JPG download, WhatsApp share, calendar picker.

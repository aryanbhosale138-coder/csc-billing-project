# Digital Seva Kendra — ऑडिट, फिक्स आणि सेटअप

## आधी हे करा (सुरक्षा)
जुन्या कोडने "Save Face" करताना तुमचा **पासवर्ड** Firebase मध्ये `owner_security/biometric` येथे अशा किल्लीने ठेवला होता, जी source code वाचणारा कोणीही तयार करू शकतो. तो login शिवाय वाचला जात होता.
Database rules सार्वजनिक असतील तर पासवर्ड उघड होऊ शकतो. (तुमचे rules आणि database मी तपासलेले नाहीत.)

1. Firebase Console → Realtime Database → `owner_security/biometric` आणि `security_alerts` डिलीट करा.
2. Rules मध्ये `database.rules.json` मधील मजकूर टाकून Publish करा. या database मध्ये इतर अ‍ॅपचा डेटा असेल तर rules एकत्र करा.
3. पासवर्ड बदला (हा पासवर्ड इतरत्र वापरला असेल तर तिथेही).

## डिप्लॉय
1. ZIP मधील सर्व `.html`, `.js`, `.css` फाईल्स एकाच फोल्डरमध्ये अपलोड करा. जुन्या `create-bill.htm` आणि मोठी एकत्रित फाईल काढा.
2. https वरच चालवा. फाईल थेट उघडल्यास (file://) login चालत नाही.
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

काढलेली वैशिष्ट्ये: DevTools lock, right-click block, idle lock, "Privacy Shield" चा overlay (blur ठेवले आहे), सार्वजनिक security alert banner, 5 चुकांनंतरचा आपोआप reset email.

## मर्यादा (महत्त्वाच्या)
- **Email link:** Firebase Spark (free) प्लॅनवर दिवसाला फक्त **5** sign-in लिंक्स. ([Firebase limits](https://firebase.google.com/docs/auth/limits))
- **15 मिनिटे** ही तपासणी वेबपेजवर होते. Firebase ची मूळ लिंक त्यानंतरही तांत्रिकदृष्ट्या वैध राहू शकते. कडक अंमलबजावणीसाठी server (Cloud Functions) लागेल.
- **2FA:** प्रत्येक login पद्धत स्वतंत्र असल्याने ही सक्तीची दुसरी पायरी नाही. Email link हा पर्यायी login आहे, आणि Authenticator तपासणी browser मध्ये होते. खऱ्या सक्तीच्या 2FA साठी Firebase Identity Platform MFA लागेल.
- **Face:** पासवर्ड या डिव्हाइसवर encrypted ठेवला जातो. डिव्हाइस हातात असलेला जाणकार व्यक्ती किंवा तुमचा व्हिडिओ याला फसवू शकतो. सामायिक कॉम्प्युटरवर वापरू नका.
- Google किंवा Email link login नंतर जुना पासवर्ड चालेनासा झाल्यास "Forgot Password" ने नवीन ठेवा.

## काय तपासले
Chromium मध्ये **सिम्युलेटेड** Firebase, database आणि face library वापरून: redirects, पासवर्ड, 2FA link (expired / used / cancel), Authenticator, password reset, face save/login/reject, voice command मजकूर, बिल save/open/delete, offline sync, जुना डेटा migration.

**तपासलेले नाही** (डिप्लॉयनंतर स्वतः तपासा): खरे Firebase login आणि ईमेल, Google Sign-In, खरा कॅमेरा/face-api, मायक्रोफोन, JPG download, WhatsApp share, calendar picker.


const API_BASE_URL = '/api-proxy.php';
const apiUrl = path => API_BASE_URL + '?path=' + encodeURIComponent(path);
const STORAGE_KEY = 'hax_non_root_client_access';
const DEVICE_KEY = 'hax_non_root_device_id';
let currentHappUrl = '';
let currentDeviceDetails = null;
const getDeviceId = () => {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) { id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'hax-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2); localStorage.setItem(DEVICE_KEY, id); }
  return id;
};
async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  let controller = null;
  let timeoutId = null;
  const requestOptions = { ...options };
  if (typeof AbortController !== 'undefined') {
    controller = new AbortController();
    requestOptions.signal = controller.signal;
  }
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      if (controller) controller.abort();
      reject(new Error('request_timeout'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetch(url, requestOptions), timeoutPromise]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

const HAX_DIRECT_API_BASE = 'https://haxreseller-production.up.railway.app';
const HAX_VISITOR_ID_KEY = 'hax_site_visitor_id';

function getHaxVisitorId() {
  let id = localStorage.getItem(HAX_VISITOR_ID_KEY) || '';
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(id)) {
    const bytes = new Uint8Array(24);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    id = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(HAX_VISITOR_ID_KEY, id);
  }
  return id;
}

async function fetchHaxEndpoint(path, options = {}, timeoutMs = 15000) {
  let primaryResponse = null;
  let primaryError = null;

  try {
    primaryResponse = await fetchWithTimeout(apiUrl(path), options, timeoutMs);
    // Keep normal proxy responses (including validation errors) on the
    // existing path. Retry directly only for proxy/routing/server failures.
    if (![404, 405, 502, 503, 504].includes(primaryResponse.status)) return primaryResponse;
  } catch (error) {
    // A browser-level network/CORS failure rejects fetch without an HTTP status.
    primaryError = error;
  }

  const headers = new Headers(options.headers || {});
  headers.set('X-Hax-Visitor-ID', getHaxVisitorId());
  headers.set('Accept', 'application/json');
  const fallbackOptions = { ...options, headers, cache: 'no-store' };

  try {
    return await fetchWithTimeout(HAX_DIRECT_API_BASE + path, fallbackOptions, timeoutMs);
  } catch (fallbackError) {
    const first = primaryError && primaryError.message ? String(primaryError.message) : '';
    const second = fallbackError && fallbackError.message ? String(fallbackError.message) : 'Direct API request failed';
    throw new Error('تعذر الوصول إلى الخادم عبر المسارين. Cloudflare: ' + (first || (primaryResponse ? 'HTTP ' + primaryResponse.status : 'غير متاح')) + '؛ Railway: ' + second);
  }
}

async function haxApi(path, body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    try {
      response = await fetchHaxEndpoint(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store'
      }, 26000);
    } catch (error) {
      if (attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 700));
        continue;
      }
      if (error && (error.name === 'AbortError' || error.message === 'request_timeout')) {
        throw new Error('استغرق الخادم وقتاً أطول من المعتاد. أعد المحاولة بعد لحظة.');
      }
      throw new Error(error && error.message ? String(error.message) : 'تعذر الاتصال بالخادم. تحقق من الإنترنت ثم حاول مجدداً.');
    }

    const raw = await response.text().catch(() => '');
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (_) {}

    if ([502, 503, 504].includes(response.status) && attempt === 0) {
      await new Promise(resolve => setTimeout(resolve, 900));
      continue;
    }
    if (response.status === 429) {
      throw new Error(data.error || 'طلبات كثيرة من هذه الشبكة. انتظر قليلاً ثم أعد المحاولة.');
    }
    if (!response.ok) {
      if (['security_block', 'site_ip_banned', 'user_banned'].includes(String(data.reason || ''))) {
        throw new Error(data.message || translations[currentLang].errUserBanned);
      }
      throw new Error(data.error || ('تعذر إكمال الطلب (HTTP ' + response.status + '). أعد المحاولة.'));
    }
    if (!raw || !data || typeof data !== 'object') {
      throw new Error('وصل رد غير صالح من الخادم. حدّث الصفحة ثم أعد المحاولة.');
    }
    return data;
  }
  throw new Error('تعذر الاتصال بالخادم. حاول مرة أخرى.');
}
let timerInterval = null;
let currentLang = localStorage.getItem('hax_non_root_lang') || 'ar';

let haxClientMaintenance = false;
let loginInProgress = false;
let haxSiteAccessBlocked = false;

function setClientMaintenanceScreen(active) {
  haxClientMaintenance = !!active;
  const screen = document.getElementById('haxMaintenanceScreen');
  const app = document.querySelector('.app-container');
  if (screen) screen.style.display = haxClientMaintenance ? 'flex' : 'none';
  if (app) app.style.display = haxClientMaintenance ? 'none' : '';
}

async function registerSiteVisit() {
  try {
    const response = await fetchHaxEndpoint('/api/public/site/visit', { cache: 'no-store' }, 8000);
    const data = await response.json().catch(() => ({}));
    if (response.status === 403 && data.blocked === true) {
      haxSiteAccessBlocked = true;
      const screen = document.getElementById('haxMaintenanceScreen');
      const app = document.querySelector('.app-container');
      const title = screen && screen.querySelector('h1');
      const message = screen && screen.querySelector('p');
      const vpnRetry = document.getElementById('vpnRetryButton');
      const vpnBlocked = data.reason === 'vpn_required';
      const userBanned = ['security_block', 'site_ip_banned', 'user_banned'].includes(String(data.reason || ''));
      if (title) title.textContent = vpnBlocked
        ? translations[currentLang].vpnBlockedTitle
        : '🚫 تم حظر هذا الاتصال';
      if (message) message.textContent = vpnBlocked
        ? translations[currentLang].vpnBlockedMessage
        : (userBanned
          ? (data.message || translations[currentLang].errUserBanned)
          : (data.error || 'لا يمكن لهذا العنوان استخدام موقع HAX_NON_ROOT.'));
      if (vpnRetry) {
        vpnRetry.style.display = vpnBlocked ? 'inline-flex' : 'none';
        vpnRetry.textContent = translations[currentLang].vpnRetry;
        vpnRetry.onclick = () => window.location.reload();
      }
      if (screen) screen.style.display = 'flex';
      if (app) app.style.display = 'none';
      return false;
    }
    return true;
  } catch (_) {
    // Keep the website available during a temporary tracking-service outage.
    return true;
  }
}

async function refreshClientMaintenance() {
  try {
    const response = await fetchHaxEndpoint('/api/public/maintenance', { cache: 'no-store' }, 7000);
    if (!response.ok) return;
    const data = await response.json();
    setClientMaintenanceScreen(!!(data.maintenance && data.maintenance.client));
  } catch (_) {
    // Fail open if the status endpoint is temporarily unreachable.
  }
}


const translations = {
  ar: {
    subTitle: "مفتاحك الآمن للاتصال السريع",
    keyLabel: "مفتاح الدخول (Nacer-XXXXXXXX_XXXXXXXX-XXXXXXXX)",
    pasteBtn: "لصق",
    loginBtn: "دخول النظام",
    noKeyText: "لا تملك مفتاحاً؟ تواصل معنا عبر القناة",
    logoutBtn: "خروج",
    secureConnected: "متصل بأمان",
    timerLabel: "الوقت المتبقي للجلسة",
    activeKeyTitle: "مفتاح الدخول النشط",
    copyBtn: "نسخ",
    deviceLbl: "الجهاز",
    deviceIdentityTitle: "هوية هذا الجهاز",
    deviceIdentityNameLabel: "اسم الجهاز",
    deviceIdentityIdLabel: "معرّف الجهاز",
    joinLbl: "تاريخ الانضمام",
    expiryLbl: "تاريخ الانتهاء",
    subscribeBtn: "إضافة الاشتراك",
    subscribeSub: "ربط مباشر مع تطبيق Happ VPN",
    appsAndCommunity: "التطبيقات والمجتمع",
    downloadHapp: "تحميل تطبيق HAPP",
    downloadHappSub: "احصل على عميل Happ الرسمي",
    telegramChannel: "قناة HAX_NON_ROOT",
    telegramJoinText: "اضغط للانضمام لقناتنا على تلغرام",
    accountSection: "الحساب",
    copyKeyTitle: "نسخ مفتاح الدخول",
    copyKeySub: "اضغط لنسخ مفتاحك",
    pushReminderTitle: "تنبيهات انتهاء المفتاح",
    pushReminderSub: "تنبيه أحمر عند بقاء ساعة ويتكرر كل 15 دقيقة",
    pushReminderEnable: "تفعيل",
    pushReminderOn: "مفعّلة ✓",
    pushReminderEnabled: "تم تفعيل تنبيهات HAX بنجاح.",
    pushReminderDenied: "إشعارات الموقع محظورة. اسمح بها من إعدادات المتصفح ثم أعد المحاولة.",
    pushReminderUnsupported: "هذا المتصفح لا يدعم إشعارات Push.",

    logoutTitle: "خروج",
    logoutSub: "مسح الجلسة المحفوظة",
    homeTab: "الرئيسية",
    settingsTab: "الإعدادات",
    errEmpty: "يرجى إدخال مفتاح الدخول",
    errFormat: "صيغة المفتاح غير صحيحة",
    errInvalid: "مفتاح غير صالح أو منتهي الصلاحية",
    errCustomAccess: "Votre clé a expiré. Veuillez en acheter une nouvelle ⛔",
    errUserBanned: "You are banned fake you🖕",
    errKeyLocked: "The key is locked on another device 📛",
    errDistributionBanned: "Stop, you fool, from trying to hack into a website and steal its data or distribute its contents 😂",
    errConn: "خطأ في الاتصال بالسيرفر",
    checking: "⏳ جاري التحقق...",
    pasted: "✔ تم اللصق",
    copied: "✔ تم نسخ المفتاح",
    launching: "🚀 جاري فتح تطبيق Happ...",
    vpnBlockedTitle: "🚫 أوقف VPN للمتابعة",
    vpnBlockedMessage: "اكتشف نظام الحماية اتصالاً عبر VPN أو Proxy أو Tor. أوقفه ثم أعد المحاولة. إذا كان عنوان IP الأصلي محظوراً مسبقاً فسيظل الحظر سارياً بعد إيقاف VPN.",
    vpnRetry: "أوقفت VPN — إعادة المحاولة"
  },
  en: {
    subTitle: "Your Secure Connection Key",
    keyLabel: "Access Key (Nacer-XXXXXXXX_XXXXXXXX-XXXXXXXX)",
    pasteBtn: "Paste",
    loginBtn: "Login",
    noKeyText: "Don't have a key? Contact channel",
    logoutBtn: "Logout",
    secureConnected: "Secure",
    timerLabel: "Session Time Remaining",
    activeKeyTitle: "Active Access Key",
    copyBtn: "Copy",
    deviceLbl: "Device",
    deviceIdentityTitle: "THIS DEVICE",
    deviceIdentityNameLabel: "Device name",
    deviceIdentityIdLabel: "Device ID",
    joinLbl: "Joined",
    expiryLbl: "Expires",
    subscribeBtn: "Add Subscription",
    subscribeSub: "Direct link with Happ VPN app",
    appsAndCommunity: "Apps & Community",
    downloadHapp: "Download HAPP App",
    downloadHappSub: "Get the official Happ client",
    telegramChannel: "HAX_NON_ROOT Channel",
    telegramJoinText: "Tap to join our Telegram channel",
    accountSection: "Account",
    copyKeyTitle: "Copy Access Key",
    copyKeySub: "Click to copy your key",
    pushReminderTitle: "Key expiry alerts",
    pushReminderSub: "Red alert at one hour remaining, repeated every 15 minutes",
    pushReminderEnable: "Enable",
    pushReminderOn: "Enabled ✓",
    pushReminderEnabled: "HAX reminders are now enabled.",
    pushReminderDenied: "Site notifications are blocked. Allow them in browser settings, then try again.",
    pushReminderUnsupported: "This browser does not support push notifications.",

    logoutTitle: "Logout",
    logoutSub: "Clear saved session",
    homeTab: "Home",
    settingsTab: "Settings",
    errEmpty: "Please enter access key",
    errFormat: "Invalid key format",
    errInvalid: "Invalid or expired key",
    errCustomAccess: "Votre clé a expiré. Veuillez en acheter une nouvelle ⛔",
    errUserBanned: "You are banned fake you🖕",
    errKeyLocked: "The key is locked on another device 📛",
    errDistributionBanned: "Stop, you fool, from trying to hack into a website and steal its data or distribute its contents 😂",
    errConn: "Server connection error",
    checking: "⏳ Checking...",
    pasted: "✔ Pasted",
    copied: "✔ Key Copied",
    launching: "🚀 Launching Happ...",
    vpnBlockedTitle: "🚫 Disable VPN to continue",
    vpnBlockedMessage: "A VPN, proxy, or Tor connection was detected. Turn it off and try again. If your original IP was already banned, that ban will remain active after VPN is disabled.",
    vpnRetry: "VPN disabled — retry"
  }
};

window.addEventListener('DOMContentLoaded', async () => {
  const siteAccessAllowed = await registerSiteVisit();
  if (!siteAccessAllowed || haxSiteAccessBlocked) return;
  await refreshClientMaintenance();
  setInterval(refreshClientMaintenance, 60000);
  applyLanguage(currentLang);
  currentDeviceDetails = await getDeviceDetails();
  if (haxClientMaintenance) return;
  const savedData = localStorage.getItem(STORAGE_KEY);
  if (!savedData) return;
  try {
    const parsed = JSON.parse(savedData);
    if (!parsed.key || !parsed.deviceId) throw new Error('invalid_session');
    const check = await haxApi('/api/check', { code: parsed.key });
    if (!check.valid) {
      if (check.reason === 'user_banned') throw new Error(check.message || translations[currentLang].errUserBanned);
      if (check.reason === 'subscription_distribution_banned') throw new Error(translations[currentLang].errDistributionBanned);
      if (check.reason === 'custom_access_message') throw new Error(check.message || translations[currentLang].errCustomAccess);
      throw new Error(check.reason || 'invalid_key');
    }
    const deviceDetails = await getDeviceDetails();
    const verified = await haxApi('/api/verify', { code: parsed.key, device_id: parsed.deviceId, ...deviceDetails });
    if (!verified.valid) {
      if (verified.reason === 'user_banned') throw new Error(verified.message || translations[currentLang].errUserBanned);
      if (verified.reason === 'key_locked_another_device' || verified.reason === 'max_devices_reached') throw new Error(translations[currentLang].errKeyLocked);
      if (verified.reason === 'subscription_distribution_banned') throw new Error(translations[currentLang].errDistributionBanned);
      if (verified.reason === 'custom_access_message') throw new Error(verified.message || translations[currentLang].errCustomAccess);
      throw new Error(verified.reason || 'invalid_key');
    }
    if (!verified.happ_url || !verified.happ_url.startsWith('happ://crypt5/')) throw new Error('تعذر تجهيز رابط Happ المشفّر');
    const expiry = Date.parse(verified.expires_at || check.expires_at);
    const created = Date.parse(check.created_at || Date.now());
    if (!Number.isFinite(expiry) || expiry <= Date.now()) throw new Error('expired');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ key: parsed.key, expiry, created, deviceId: parsed.deviceId }));
    openDashboard(parsed.key, expiry, created, verified.happ_url);
  } catch(e) {
    localStorage.removeItem(STORAGE_KEY);
    if (e.message === translations[currentLang].errUserBanned ||
        e.message === translations[currentLang].errKeyLocked ||
        e.message === translations[currentLang].errDistributionBanned ||
        e.message === translations[currentLang].errCustomAccess) showError(e.message);
  }
});

function toggleLanguage() {
  currentLang = currentLang === 'ar' ? 'en' : 'ar';
  localStorage.setItem('hax_non_root_lang', currentLang);
  applyLanguage(currentLang);
}

function applyLanguage(lang) {
  document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  document.documentElement.setAttribute('lang', lang);
  document.getElementById('langIndicator').innerText = lang === 'ar' ? 'EN' : 'AR';
  document.getElementById('langIndicator2').innerText = lang === 'ar' ? 'EN' : 'AR';

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (translations[lang][key]) {
      el.innerText = translations[lang][key];
    }
  });
}

function showTab(tabName) {
  document.querySelectorAll('.pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  if (tabName === 'home') {
    document.getElementById('homePane').classList.add('active');
    document.getElementById('navHome').classList.add('active');
  } else if (tabName === 'settings') {
    document.getElementById('settingsPane').classList.add('active');
    document.getElementById('navSettings').classList.add('active');
  }
}

async function pasteKeyFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      document.getElementById('accessKey').value = text.trim();
      showToast(translations[currentLang].pasted);
    }
  } catch (e) {
    showToast("⚠ Clipboard permission required");
  }
}

function toggleKeyVisibility() {
  const input = document.getElementById('accessKey');
  input.type = input.type === 'password' ? 'text' : 'password';
}

// زر التشويش أو إظهار المفتاح داخل لوحة التحكم
function toggleDisplayKeyMask() {
  const el = document.getElementById('displayKey');
  el.classList.toggle('blurred');
}

async function login() {
  if (loginInProgress) return;
  const key = document.getElementById('accessKey').value.trim().toUpperCase();
  if (!key) { showError(translations[currentLang].errEmpty); return; }

  const button = document.querySelector('[data-hax-action="login"]');
  loginInProgress = true;
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = translations[currentLang].checking;
  }
  document.getElementById('errorMsg').classList.remove('show');
  showToast(translations[currentLang].checking);

  try {
    const check = await haxApi('/api/check', { code: key });
    if (!check.valid) {
      if (check.reason === 'maintenance') { setClientMaintenanceScreen(true); return; }
      if (check.reason === 'code_expired') throw new Error('الكود منتهي الصلاحية');
      if (check.reason === 'code_disabled') throw new Error('تم إيقاف هذا الكود');
      if (check.reason === 'user_banned') throw new Error(check.message || translations[currentLang].errUserBanned);
      if (check.reason === 'subscription_distribution_banned') throw new Error(translations[currentLang].errDistributionBanned);
      if (check.reason === 'custom_access_message') throw new Error(check.message || translations[currentLang].errCustomAccess);
      throw new Error(translations[currentLang].errInvalid);
    }
    const deviceId = getDeviceId();
    const deviceDetails = await getDeviceDetails();
    currentDeviceDetails = deviceDetails;
    const verified = await haxApi('/api/verify', { code: key, device_id: deviceId, ...deviceDetails });
    if (!verified.valid) {
      if (verified.reason === 'user_banned') throw new Error(verified.message || translations[currentLang].errUserBanned);
      if (verified.reason === 'key_locked_another_device' || verified.reason === 'max_devices_reached') throw new Error(translations[currentLang].errKeyLocked);
      if (verified.reason === 'subscription_distribution_banned') throw new Error(translations[currentLang].errDistributionBanned);
      if (verified.reason === 'custom_access_message') throw new Error(verified.message || translations[currentLang].errCustomAccess);
      if (verified.reason === 'maintenance') { setClientMaintenanceScreen(true); return; }
      if (verified.reason === 'happ_link_unavailable') throw new Error(verified.error || 'تعذر إنشاء رابط Happ المشفّر');
      throw new Error(translations[currentLang].errInvalid);
    }
    if (!verified.happ_url || !verified.happ_url.startsWith('happ://crypt5/')) throw new Error('تعذر تجهيز رابط Happ المشفّر');
    const expiryTime = Date.parse(verified.expires_at || check.expires_at);
    const createdTime = Date.parse(check.created_at || Date.now());
    if (!Number.isFinite(expiryTime) || expiryTime <= Date.now()) throw new Error('لم تصل مدة صلاحية الكود من الخادم. أعد المحاولة.');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ key, expiry: expiryTime, created: createdTime, deviceId }));
    openDashboard(key, expiryTime, createdTime, verified.happ_url);
  } catch(e) {
    showError(e.message || translations[currentLang].errConn);
  } finally {
    loginInProgress = false;
    if (button) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = translations[currentLang].loginBtn;
    }
  }
}
async function getDeviceDetails() {
  const ua = navigator.userAgent || '';
  let model = '';
  let platform = navigator.userAgentData?.platform || navigator.platform || '';
  let browser = 'متصفح غير معروف';
  if (/EdgA?\//i.test(ua)) browser = 'Edge';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua) || /FxiOS\//i.test(ua)) browser = 'Firefox';
  else if (/CriOS\//i.test(ua)) browser = 'Chrome';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  try {
    if (navigator.userAgentData?.getHighEntropyValues) {
      const hints = await Promise.race([
        navigator.userAgentData.getHighEntropyValues(['model', 'platform']),
        new Promise(resolve => setTimeout(() => resolve({}), 2500))
      ]);
      model = String(hints.model || '').trim();
      platform = String(hints.platform || platform || '').trim();
    }
  } catch (_) {}

  if (!model) {
    const androidMatch = ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]+)?[;)]/i);
    if (androidMatch) {
      const candidate = androidMatch[1].replace(/\s+Build\/.*/i, '').trim();
      if (candidate && !/^(?:K|wv|mobile|linux|armv\d+|unknown)$/i.test(candidate)) model = candidate;
    }
  }

  if (!model) {
    if (/iPhone/i.test(ua)) model = 'iPhone · ' + browser;
    else if (/iPad/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1)) model = 'iPad · ' + browser;
    else if (/Android/i.test(ua) || /Android/i.test(platform)) model = 'Android phone · ' + browser;
    else if (/Windows/i.test(ua) || /Win/i.test(platform)) model = 'Windows PC · ' + browser;
    else if (/Macintosh|Mac OS X/i.test(ua) || /macOS|Mac/i.test(platform)) model = 'Mac · ' + browser;
    else if (/CrOS/i.test(ua)) model = 'Chromebook · ' + browser;
    else if (/Linux/i.test(ua) || /Linux/i.test(platform)) model = 'Linux device · ' + browser;
    else model = 'جهاز غير محدد · ' + browser;
  }

  return {
    device_model: model.slice(0, 80),
    device_platform: String(platform || (/Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : 'غير معروف')).slice(0, 40)
  };
}

function detectDeviceLabel() {
  const details = currentDeviceDetails || {};
  const model = String(details.device_model || '').trim();
  if (model && !/^(Android phone|جهاز غير محدد|Linux device)/i.test(model)) return model.slice(0, 34);
  const ua = navigator.userAgent || '';
  const platform = navigator.userAgentData?.platform || navigator.platform || '';
  if (/iPad|iPhone|iPod/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPhone / iPad';
  if (/Android/i.test(ua)) return 'Android phone';
  if (/Windows/i.test(ua) || /Win/i.test(platform)) return 'Windows PC';
  if (/CrOS/i.test(ua)) return 'Chromebook';
  if (/Mac OS X|Macintosh/i.test(ua) || /Mac/i.test(platform)) return 'Mac';
  if (/Linux/i.test(ua) || /Linux/i.test(platform)) return 'Linux device';
  return 'Unknown device';
}

function renderDeviceIdentity() {
  const name = document.getElementById('settingsDeviceName');
  const idNode = document.getElementById('settingsDeviceId');
  const model = (currentDeviceDetails && currentDeviceDetails.device_model) || detectDeviceLabel();
  const deviceId = getDeviceId().replace(/-/g, '').toUpperCase();
  if (name) name.textContent = String(model).slice(0, 52);
  if (idNode) idNode.textContent = 'HAX-' + deviceId.slice(0, 8);
}

function openDashboard(key, expiry, created, happUrl) {
  currentHappUrl = (typeof happUrl === 'string' && happUrl.startsWith('happ://crypt5/')) ? happUrl : '';
  document.getElementById('displayKey').textContent = key;
  document.getElementById('deviceOs').textContent = detectDeviceLabel();
  document.getElementById('deviceOs').classList.add('device-model-value');
  renderDeviceIdentity();

  const options = { year: 'numeric', month: 'short', day: 'numeric' };
  document.getElementById('activationDate').textContent = new Date(created).toLocaleDateString('en-US', options);
  document.getElementById('expiryDate').textContent = new Date(expiry).toLocaleDateString('en-US', options);

  document.getElementById('loginView').classList.remove('active');
  document.getElementById('dashView').classList.add('active');

  startCountdown(expiry, created);
  refreshPushReminderStatus();
}



function setPushReminderButton(text, disabled) {
  const button = document.getElementById('pushReminderButton');
  if (!button) return;
  button.textContent = text;
  button.disabled = Boolean(disabled);
}

async function refreshPushReminderStatus() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) return;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) setPushReminderButton(translations[currentLang].pushReminderOn, false);
  } catch (_) {}
}

function base64UrlToBytes(value) {
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  const normalized = padded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

async function enableExpiryPushNotifications() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  if (!saved.key || !saved.deviceId) {
    showError(translations[currentLang].errInvalid);
    return;
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    showError(translations[currentLang].pushReminderUnsupported);
    return;
  }
  if (Notification.permission === 'denied') {
    showError(translations[currentLang].pushReminderDenied);
    return;
  }

  const button = document.getElementById('pushReminderButton');
  if (button) {
    button.disabled = true;
    button.textContent = currentLang === 'ar' ? 'جاري التفعيل…' : 'Enabling…';
  }
  try {
    let permission = Notification.permission;
    if (permission === 'default') permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error(translations[currentLang].pushReminderDenied);

    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const keyResult = await haxApi('/api/push/vapid-public-key', {});
    if (!keyResult.publicKey) throw new Error('تعذر الحصول على مفتاح الإشعارات من الخادم.');
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(keyResult.publicKey)
      });
    }
    await haxApi('/api/push/subscribe', {
      code: saved.key,
      device_id: saved.deviceId,
      subscription: subscription.toJSON()
    });
    setPushReminderButton(translations[currentLang].pushReminderOn, false);
    showToast(translations[currentLang].pushReminderEnabled);
  } catch (error) {
    setPushReminderButton(translations[currentLang].pushReminderEnable, false);
    showError(error.message || 'تعذر تفعيل إشعارات HAX.');
  }
}

function updateDurationMeter(ratio) {
  const container = document.getElementById('timeProgressTicks');
  if (!container) return;
  // Custom HAX dial: an open 300-degree arc with 52 markers, not a full copied ring.
  const totalTicks = 52;
  if (!container.dataset.ready) {
    const ns = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < totalTicks; i++) {
      const angle = (-150 + (i / (totalTicks - 1)) * 300) * Math.PI / 180;
      const major = i % 13 === 0 || i === totalTicks - 1;
      const inner = major ? 124 : 130;
      const outer = major ? 146 : (i % 4 === 0 ? 143 : 140);
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', (160 + Math.cos(angle) * inner).toFixed(2));
      line.setAttribute('y1', (160 + Math.sin(angle) * inner).toFixed(2));
      line.setAttribute('x2', (160 + Math.cos(angle) * outer).toFixed(2));
      line.setAttribute('y2', (160 + Math.sin(angle) * outer).toFixed(2));
      line.setAttribute('class', 'dial-tick' + (major ? ' major' : ''));
      container.appendChild(line);
    }
    container.dataset.ready = '1';
  }
  const elapsed = Math.max(0, Math.min(1, Number(ratio) || 0));
  const activeTicks = Math.round(elapsed * totalTicks);
  Array.from(container.children).forEach((tick, index) => {
    tick.classList.toggle('active', index < activeTicks);
  });
}

function startCountdown(expiryTime, startTime) {
  if (timerInterval) clearInterval(timerInterval);

  function updateTimer() {
    const now = Date.now();
    const diff = expiryTime - now;

    if (diff <= 0) {
      document.getElementById('mainTimerDisplay').innerHTML = '<span>00</span><span class="timer-unit">EXPIRED</span>';
      updateDurationMeter(1);
      clearInterval(timerInterval);
      return;
    }

    const totalDuration = Number(expiryTime) - Number(startTime);
    const elapsedRatio = Number.isFinite(totalDuration) && totalDuration > 0 ? Math.max(0, Math.min(1, 1 - (diff / totalDuration))) : 0;
    updateDurationMeter(elapsedRatio);

    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    const hStr = String(hours).padStart(2, '0');
    const mStr = String(minutes).padStart(2, '0');
    const sStr = String(seconds).padStart(2, '0');

    document.getElementById('mainTimerDisplay').innerHTML = `
      <span>${sStr}</span><span class="timer-unit">S</span>
      <span>${mStr}</span><span class="timer-unit">M</span>
      <span>${hStr}</span><span class="timer-unit">H</span>
    `;
  }

  updateTimer();
  timerInterval = setInterval(updateTimer, 1000);
}

function showError(msg) {
  const el = document.getElementById('errorMsg');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 4000);
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}

function copyKey() {
  const key = document.getElementById('displayKey').textContent.trim();
  if (key && key !== '-') {
    navigator.clipboard.writeText(key);
    showToast(translations[currentLang].copied);
  }
}

function logout() {
  if (timerInterval) clearInterval(timerInterval);
  currentHappUrl = '';
  currentDeviceDetails = null;
  localStorage.removeItem(STORAGE_KEY);
  document.getElementById('dashView').classList.remove('active');
  document.getElementById('loginView').classList.add('active');
  document.getElementById('accessKey').value = '';
}

async function launchVpnHub() {
  if (!currentHappUrl || !currentHappUrl.startsWith('happ://crypt5/')) {
    showError('رابط اشتراك Happ المشفّر غير متوفر. أعد التحقق من الكود.');
    return;
  }

  // Check server-side revocation before handing the encrypted URL to Happ.
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (saved.key) {
      const check = await haxApi('/api/check', { code: saved.key });
      if (!check.valid) {
        const message = check.reason === 'user_banned'
          ? (check.message || translations[currentLang].errUserBanned)
          : (check.reason === 'subscription_distribution_banned'
            ? translations[currentLang].errDistributionBanned
            : (check.reason === 'custom_access_message'
            ? (check.message || translations[currentLang].errCustomAccess)
            : (check.reason === 'code_expired' ? 'الكود منتهي الصلاحية' : translations[currentLang].errInvalid)));
        logout();
        showError(message);
        return;
      }
    }
  } catch (error) {
    showError(error.message || translations[currentLang].errConn);
    return;
  }

  showToast(translations[currentLang].launching);
  setTimeout(() => {
    window.location.href = currentHappUrl;
  }, 1000);
}


// Connection latency polling removed to avoid repeated background health requests.

document.addEventListener('click', event => {
  const control = event.target.closest('[data-hax-action], [data-hax-tab]');
  if (!control) return;
  if (control.dataset.haxTab) {
    showTab(control.dataset.haxTab);
    return;
  }
  switch (control.dataset.haxAction) {
    case 'toggle-language': toggleLanguage(); break;
    case 'toggle-key-visibility': toggleKeyVisibility(); break;
    case 'paste-key': pasteKeyFromClipboard(); break;
    case 'login': login(); break;
    case 'logout': logout(); break;
    case 'toggle-display-key': toggleDisplayKeyMask(); break;
    case 'copy-key': copyKey(); break;
    case 'enable-expiry-push': enableExpiryPushNotifications(); break;
    case 'launch-vpn': launchVpnHub(); break;
  }
});


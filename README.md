# HAX_NON_ROOT

الموقع الرئيسي لـ **HAX_NON_ROOT**. الواجهة ثابتة، بينما طلبات التحقق تمر عبر Cloudflare Pages Worker إلى خدمة HAX_RESELLER الحالية.

## نشر الموقع على Cloudflare Pages

المستودع يحتوي على سكربت تجهيز خاص بـCloudflare. عند إنشاء Pages project اربطه بهذا المستودع واضبط:

- Production branch: `main`
- Framework preset: `None`
- Root directory: `/`
- Build command: `bash cloudflare-build.sh`
- Build output directory: `dist`

يقوم السكربت بإعداد مجلد `dist` ويضع داخله الصفحة وملفاتها وملفات `config/` و`assets/` وملفات Cloudflare `_worker.js` و`_headers`. لا ينسخ ملف `api-proxy.php`؛ فالـWorker يعالج المسار القديم نفسه من دون تشغيل PHP.

## الاتصال بالخادم

- واجهة الموقع: Cloudflare Pages.
- وسيط API: Cloudflare Pages Advanced Mode Worker الموجود في `_worker.js`.
- خادم التحقق ولوحات المدير والموزعين: خدمة HAX_RESELLER الحالية على Railway.

الـWorker يمرّر فقط المسارات العامة المسموح بها إلى:
`https://haxreseller-production.up.railway.app`

لا يحتاج المتصفح إلى الاتصال مباشرةً بنطاق Railway؛ جميع طلبات الموقع تمر عبر نفس نطاق Cloudflare.

## سر Cloudflare

أضف `HAX_SITE_PROXY_SECRET` في Cloudflare Pages كمتغير Production، باستخدام القيمة نفسها الموجودة في Variables لخدمة `HAX_RESELLER` على Railway. لا تغيّر قيمة Railway ولا تضعها في ملفات GitHub.

## ملفات مهمة

- `index.html`: واجهة HAX_NON_ROOT.
- `client.js`: منطق العميل والتحقق من المفاتيح.
- `_worker.js`: وسيط Cloudflare والتحقق من المسارات المسموح بها.
- `_headers`: ترويسات الأمان وسياسة المحتوى.
- `cloudflare-build.sh`: تجهيز ملفات النشر.
- `assets/`: أصول الواجهة العامة فقط.
- ملفات الاشتراك الأصلية وإعدادات البروكسي لا توضع في هذا المستودع ولا في ملفات Pages. يحتفظ بها المستودع الخاص `Nacer-22/HAX_NON_ROOT`، ويقرأها خادم Railway باستخدام `GITHUB_CONFIG_TOKEN` ثم يمرّر الاشتراك عبر بوابة خاصة تتحقق من رمز الاشتراك وبيانات الجهاز.

## ملاحظات

- لا تضع كلمات مرور المدير أو JWT أو مفاتيح سرية أو ملفات JSON الخاصة بالبروكسي أو روابط الاشتراك في هذا المستودع العام.
- ملفات HTML وJavaScript التي تعمل داخل المتصفح يمكن لأي زائر تنزيلها وقراءتها؛ لا تضع فيها أسراراً. الحماية الحقيقية تكون في الخادم والملفات الخاصة، لا في تصغير JavaScript أو تشفير أسماء المتغيرات.
- يمنع `_worker.js` جميع الطلبات إلى `/config/*`، كما يتحقق سكربت البناء من عدم وجود مجلد `config` في ملفات Pages المنشورة.
- إذا سبق نشر بيانات اتصال أو رابط اشتراك في مستودع عام، فاحذفها من النسخة الحالية وبدّل بيانات الاتصال/الرابط القديمة؛ حذف الملف من آخر commit لا يمحو نسخ Git السابقة.
- Cloudflare Pages يستضيف الواجهة والوسيط فقط؛ لا ينقل خدمة Node.js الخلفية من Railway تلقائياً.
- ملف `api-proxy.php` محفوظ في المصدر للتوافق مع الاستضافة القديمة، لكنه مستبعد من مجلد Cloudflare المنشور.

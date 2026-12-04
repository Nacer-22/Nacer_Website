# نشر HAX_NON_ROOT على Cloudflare Pages

## الإعداد مرة واحدة

1. افتح Cloudflare Dashboard ثم **Workers & Pages** ثم **Create application** ثم **Pages**.
2. اختر **Connect to Git** واربط حساب GitHub.
3. اختر المستودع `Nacer-22/Nacer_Website` والفرع `main`.
4. اضبط الإعدادات كالتالي:

| الإعداد | القيمة |
|---|---|
| Framework preset | None |
| Root directory | `/` |
| Build command | `bash cloudflare-build.sh` |
| Build output directory | `dist` |

5. اضغط **Save and Deploy**.

## إعداد سرّ وسيط الحماية (ضروري)

خدمة HAX_RESELLER على Railway تحتوي على متغير `HAX_SITE_PROXY_SECRET`. يجب إضافة المتغير نفسه إلى Cloudflare Pages:

1. افتح Railway ثم خدمة `HAX_RESELLER` في بيئة `production`، ومن **Variables** انسخ قيمة `HAX_SITE_PROXY_SECRET` الحالية.
2. افتح مشروع Pages ثم **Settings → Variables and Secrets**.
3. أضف متغيراً باسم `HAX_SITE_PROXY_SECRET` والصق القيمة نفسها تماماً ضمن **Production**.
4. أعد نشر Pages بعد حفظ المتغير.

لا تغيّر قيمة Railway ولا تضع هذا السر في GitHub أو داخل `client.js`. لا يمكن للمتصفح قراءته؛ يستخدمه الـWorker فقط عند الاتصال بالخادم الخلفي.

## اختبار بعد النشر

افتح رابط Pages الذي ينتهي بـ `.pages.dev` وتأكد من ظهور الصفحة. بعد ذلك افتح:

`https://YOUR-PROJECT.pages.dev/api-proxy.php?path=%2Fhealth`

يجب أن يعيد استجابة JSON من خدمة HAX_RESELLER. استبدل `YOUR-PROJECT` باسم مشروع Pages الفعلي.

## مهم

- لا ترفع مجلد المستودع مباشرةً كملفات ثابتة؛ استخدم إعدادات البناء أعلاه كي يكون `_worker.js` داخل مجلد الإخراج الجذري، ولا يتم نشر ملف PHP.
- لا تغيّر `API_BASE_URL` في `client.js`؛ فهو يستخدم وسيطاً من نفس نطاق الموقع.
- خدمة HAX_RESELLER الخلفية تبقى على Railway في هذا الإصدار. لا تضع أسرارها في GitHub أو في JavaScript المتصفح.
- إذا فشل اختبار `/health` مع أن الصفحة تظهر، فالمشكلة تكون في اتصال الـWorker بخدمة Railway أو في حالة الخدمة الخلفية، وليست في ملفات الواجهة.

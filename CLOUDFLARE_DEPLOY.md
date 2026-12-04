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

## اختبار بعد النشر

افتح رابط Pages الذي ينتهي بـ `.pages.dev` وتأكد من ظهور الصفحة. بعد ذلك افتح:

`https://YOUR-PROJECT.pages.dev/api-proxy.php?path=%2Fhealth`

يجب أن يعيد استجابة JSON من خدمة HAX_RESELLER. استبدل `YOUR-PROJECT` باسم مشروع Pages الفعلي.

## مهم

- لا ترفع مجلد المستودع مباشرةً كملفات ثابتة؛ استخدم إعدادات البناء أعلاه كي يكون `_worker.js` داخل مجلد الإخراج الجذري، ولا يتم نشر ملف PHP.
- لا تغيّر `API_BASE_URL` في `client.js`؛ فهو يستخدم وسيطاً من نفس نطاق الموقع.
- خدمة HAX_RESELLER الخلفية تبقى على Railway في هذا الإصدار. لا تضع أسرارها في GitHub أو في JavaScript المتصفح.
- إذا فشل اختبار `/health` مع أن الصفحة تظهر، فالمشكلة تكون في اتصال الـWorker بخدمة Railway أو في حالة الخدمة الخلفية، وليست في ملفات الواجهة.

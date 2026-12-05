/* HAX_NON_ROOT push notification worker */
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  const options = {
    body: data.body || "🚨 تبقّت ساعة أو أقل على انتهاء مفتاح HAX الخاص بك. جدّد الآن.",
    icon: "/hax-push.svg",
    badge: "/hax-push.svg",
    tag: data.tag || "hax-key-expiry",
    renotify: true,
    requireInteraction: true,
    vibrate: [220, 90, 220],
    timestamp: Date.now(),
    data: { url: data.url || "https://t.me/Nacer_22" },
    actions: [{ action: "renew", title: "شراء / تجديد" }]
  };
  event.waitUntil(self.registration.showNotification(data.title || "HAX_NON_ROOT · تنبيه انتهاء المفتاح", options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = event.action === "renew"
    ? "https://t.me/Nacer_22"
    : ((event.notification.data && event.notification.data.url) || "https://t.me/Nacer_22");
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

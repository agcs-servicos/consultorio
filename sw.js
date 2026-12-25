// Só recebe avisos. Não guarda páginas nem dados de pacientes no aparelho.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  const ficha = d.titulo === "Ficha recebida";
  e.waitUntil(self.registration.showNotification(d.titulo || "Consultório", { body: d.corpo || "Abra a agenda.", tag: ficha ? "ficha-" + Date.now() : d.tag, icon: "icone.png", badge: "icone.png", data: { dia: d.dia, ficha } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.ficha ? "./#/fichas" : "./#/agenda" + (e.notification.data?.dia ? "/" + e.notification.data.dia : ""), self.registration.scope).href;
  e.waitUntil((async () => {
    const [aberta] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (aberta) { await aberta.focus(); return aberta.postMessage({ abrir: url }); }
    return self.clients.openWindow(url);
  })());
});

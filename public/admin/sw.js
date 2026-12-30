// Recibe los avisos de pedidos nuevos, también con el panel cerrado.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (evento) => evento.waitUntil(self.clients.claim()));

// Solo las ventanas del panel: la tienda está en el mismo sitio.
const paneles = async () =>
  (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) =>
    new URL(c.url).pathname.startsWith('/admin/')
  );

self.addEventListener('push', (evento) => {
  let datos = {};
  try {
    datos = evento.data?.json() ?? {};
  } catch {
    // Sin datos legibles igual hay que avisar: el navegador exige mostrar algo.
  }
  evento.waitUntil(
    Promise.all([
      self.registration.showNotification(datos.titulo ?? 'Pedido nuevo', {
        body: datos.cuerpo ?? 'Abrí el panel para verlo.',
        icon: '/admin/icono-192.png',
        tag: datos.pedido_id ? `pedido-${datos.pedido_id}` : undefined,
      }),
      paneles().then((abiertos) => {
        // Uno solo hace sonar la campana, para que no suenen todos a la vez.
        const suena = abiertos.find((panel) => panel.visibilityState === 'visible') ?? abiertos[0];
        abiertos.forEach((panel) => panel.postMessage({ tipo: 'pedido-nuevo', suena: panel === suena }));
      }),
    ])
  );
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  evento.waitUntil(paneles().then(([abierto]) => (abierto ? abierto.focus() : self.clients.openWindow('/admin/'))));
});

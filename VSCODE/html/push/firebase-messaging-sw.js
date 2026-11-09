importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
importScripts('../js/push-config.js');

firebase.initializeApp({
  apiKey: 'AIzaSyAruYX883CuAYkes1Uq-eYt7ZgpWR0iUG4',
  authDomain: 'ombak-nusantara.firebaseapp.com',
  projectId: 'ombak-nusantara',
  storageBucket: 'ombak-nusantara.firebasestorage.app',
  messagingSenderId: '874381163137',
  appId: '1:874381163137:web:c73d64a041fbab2b7c2b80',
  measurementId: 'G-33TLT4ZE17'
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage(payload => {
  const data = payload.data || {};
  const title = data.title || 'Info MySpensab';
  self.registration.showNotification(title, {
    body: data.body || 'Ada informasi baru untuk kelasmu.',
    icon: '../asset/spensablogo.png',
    badge: '../asset/spensablogo.png',
    tag: `${data.type || 'info'}-${data.classId || 'kelas'}`,
    data: { url: data.url || '/index.html' }
  });
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || '/index.html', self.location.origin).href;
  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clientsList) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client && client.url !== targetUrl) await client.navigate(targetUrl);
        return;
      }
    }
    await self.clients.openWindow(targetUrl);
  })());
});

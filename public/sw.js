const CACHE = 'kura-v48';
const SHELL = ['/', '/app.js', '/agent.js', '/mind.js', '/mirror.js', '/apps.js', '/looks.js', '/interpret.js', '/docs.js', '/live.js', '/listen.js', '/slides.js', '/extra.js', '/fix.js', '/graph.js', '/paper.js', '/study.js', '/think.js', '/api.js', '/md.js', '/office.js', '/talk.js', '/facts.js', '/paths.js', '/themes.js', '/pairs.js', '/past.js', '/voice.js', '/call.js', '/pcm.js', '/style.css', '/manifest.webmanifest', '/icon-192.png'];
addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || /^\/(sandbox|frame)/.test(u.pathname)) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match('/') : Response.error())));
});

// 通知の中身は送られてこないので、ログイン済みの端末として題名を取りに行く
addEventListener('push', e => e.waitUntil(fetch('/api/notices').then(r => r.ok ? r.json() : {}).catch(() => ({}))
  .then(n => registration.showNotification('Kura', { body: n.title || '新しい知らせがあります', icon: '/icon-192.png', tag: 'kura-' + (n.n || 0), data: { conv: n.conv } }))));
addEventListener('notificationclick', e => {
  e.notification.close(); const to = '/' + (e.notification.data?.conv ? '?c=' + e.notification.data.conv : '');
  e.waitUntil(clients.matchAll({ type: 'window' }).then(async ws => { const w = ws[0]; if (!w) return clients.openWindow(to); await w.focus(); w.postMessage({ open: e.notification.data?.conv }); }));
});

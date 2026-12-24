/* 雪夜来信 · Service Worker
 * 首次访问并安装后，页面、样式、脚本和最近一次文案会被缓存，断网也能打开。
 * 文案和页面都采用 network-first：联网时永远先拿最新内容，失败才回退到缓存。
 */

const CACHE_NAME = 'snowletter-shell-v1.0.0';
const CORE_ASSETS = [
  '/',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/api/content',
  '/icons/favicon.svg',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(CORE_ASSETS);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

function offlineFallback() {
  return new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>雪夜来信</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071713;color:#f7f0e2;font-family:serif;text-align:center;padding:24px}span{color:#efc57d;font-size:32px}p{line-height:1.9}</style><main><span>✦</span><h1>雪暂时挡住了信号</h1><p>请联网后刷新页面。<br>雪夜来信，稍后再见。</p></main></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

async function networkFirst(request, cacheKey = request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(cacheKey, response.clone());
    return response;
  } catch {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    return null;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 后台与实时事件流不经过离线缓存
  if (url.pathname === '/api/events' || url.pathname.startsWith('/api/admin/')) return;
  if (url.pathname === '/admin' || url.pathname === '/admin/' || url.pathname === '/admin.html') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const result = await networkFirst(request, '/');
        if (result) return result;
        return offlineFallback();
      })(),
    );
    return;
  }

  if (url.pathname === '/api/content' || url.pathname === '/content.json') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(request);
          if (response && response.ok) await cache.put('/api/content', response.clone());
          return response;
        } catch {
          const cached = await cache.match('/api/content');
          return cached || Response.error();
        }
      })(),
    );
    return;
  }

  if (url.pathname.startsWith('/api/')) return;

  const isCodeOrStyle =
    ['style', 'script'].includes(request.destination) ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.webmanifest');

  if (isCodeOrStyle) {
    event.respondWith(
      (async () => {
        const result = await networkFirst(request);
        return result || Response.error();
      })(),
    );
    return;
  }

  // 图标等静态资源：先用缓存，同时在后台更新
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) {
        fetch(request)
          .then((response) => {
            if (response && response.ok) cache.put(request, response.clone());
          })
          .catch(() => {});
        return cached;
      }
      try {
        const response = await fetch(request);
        if (response && response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return Response.error();
      }
    })(),
  );
});

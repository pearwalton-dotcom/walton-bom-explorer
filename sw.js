/* Walton BOM Live PWA Service Worker (Strict No-Store Live First) */
const CACHE_NAME = 'walton-bom-shell-v33';
const SHELL_ASSETS = [
  './manifest.json',
  './icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Live APIs, version metadata & large data catalogs must always bypass SW cache
  if (
    url.pathname.indexOf('/api/') !== -1 ||
    url.pathname.indexOf('/boms/') !== -1 ||
    url.pathname.indexOf('version_state.json') !== -1 ||
    url.pathname.indexOf('system_version.js') !== -1 ||
    url.pathname.indexOf('supabase_config.js') !== -1 ||
    url.pathname.indexOf('supabase_bridge.js') !== -1 ||
    url.pathname.indexOf('bom_automation_ui.js') !== -1 ||
    url.pathname.indexOf('automation_status_snapshot.js') !== -1 ||
    url.pathname.indexOf('rm_where_used_data.js') !== -1 ||
    url.pathname.indexOf('active_bom_catalog.js') !== -1 ||
    url.pathname.indexOf('boms_manifest.js') !== -1 ||
    url.pathname.indexOf('ebs_daily_bom_data.js') !== -1 ||
    url.pathname.indexOf('bom_cache.js') !== -1
  ) {
    return;
  }

  // Always bypass HTTP disk cache when fetching live app files so edits appear immediately
  const liveReq = new Request(req, { cache: 'no-store' });
  event.respondWith(
    fetch(liveReq)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

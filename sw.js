'use strict';
// Scope by installation directory so updating one site cannot evict sibling caches.
const release = 'fce47697af6c1ed6';
const base = new URL(self.registration.scope);
const prefix = 'yueya-shell:' + base.pathname + ':';
const cacheName = prefix + release;
const absolute = path => new URL(path, base).href;
const shell = base.href;
const resources = ['', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'].map(absolute);

async function loadShell() {
  const responses = await Promise.all(resources.map(async url => {
    // A captive portal, login page or stale response must never replace a good install.
    const res = await fetch(url, {mode:'same-origin', credentials:'same-origin', cache:'reload', redirect:'error'});
    if (!res.ok || res.status !== 200 || res.url !== url) throw Error('static resource unavailable');
    if (url === shell) {
      const html = await res.clone().text();
      if (!html.includes('<meta name="yueya-release" content="'+release+'">')) throw Error('shell version mismatch');
    } else if (url.endsWith('webmanifest')) {
      if ((await res.clone().json()).short_name !== '月牙') throw Error('invalid manifest');
    } else {
      const bytes = new Uint8Array(await res.clone().arrayBuffer());
      if (bytes[0]!==137 || bytes[1]!==80 || bytes[2]!==78 || bytes[3]!==71) throw Error('invalid icon');
    }
    return res;
  }));
  const cache = await caches.open(cacheName);
  await Promise.all(responses.map((res,i) => cache.put(resources[i], res)));
}
self.addEventListener('install', event => {
  event.waitUntil(loadShell().then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key!==cacheName && /^[0-9a-f]{16}$/.test(key.slice(prefix.length))) {
        await caches.delete(key);
      }
    }
    // Do not reload the open editor. The next navigation will use the new shell.
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method!=='GET') return;
  const u = new URL(req.url);
  if (u.origin!==base.origin) return;
  const canonical = req.mode==='navigate' && [base.pathname,base.pathname+'index.html'].includes(u.pathname) ? shell : u.href;
  if (!resources.includes(canonical)) return;
  event.respondWith((async()=>{
    const cache = await caches.open(cacheName);
    const local = await cache.match(canonical,{ignoreVary:true});
    if (local) return local;
    return fetch(req);
  })());
});
self.addEventListener('message', event=>{
  if (event.data!=='yueya:offline-status' || !event.ports[0]) return;
  event.waitUntil((async()=>{
    const cache = await caches.open(cacheName);
    const present = await Promise.all(resources.map(url=>cache.match(url,{ignoreVary:true})));
    event.ports[0].postMessage({release, ready:present.every(Boolean)});
  })());
});

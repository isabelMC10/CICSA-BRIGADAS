const CACHE="cicsa-mvp-v1";
const ASSETS=["/","/index.html","/app.js","/manifest.webmanifest","/dashboard.html"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))); self.skipWaiting();});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(caches.delete)))); self.clients.claim();});
self.addEventListener("fetch",e=>{
  const url=new URL(e.request.url);
  if(ASSETS.includes(url.pathname)){ e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))); }
  else { e.respondWith(fetch(e.request).catch(()=>caches.match("/"))); }
});

// Cache "network first": online prende l'ultima versione, offline usa la copia salvata. I dati stanno in IndexedDB.
const CACHE='crm-mutua-v4';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./','index.html','app.js','app.css','manifest.webmanifest','icon.svg','icon-180.png','icon-192.png','icon-512.png'])).catch(()=>{}))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{if(!r.ok)return caches.match(e.request).then(c=>c||r);const copia=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copia));return r})
    .catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('./'))));
});

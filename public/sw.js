// Réseau d'abord : le site reste à jour, le cache ne sert que hors connexion.
const CACHE='benore-v1';
const SHELL=['/','/style.css','/app.js','/products.js','/assets/collection-reference.webp','/assets/hero-illustration.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request,url=new URL(r.url);
 // Jamais de cache pour les commandes, les messages, l'administration ni la vidéo.
 if(r.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/')||r.headers.has('range'))return;
 e.respondWith(fetch(r).then(res=>{if(res.status===200){const copy=res.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(r,copy)))}return res})
  .catch(async()=>await caches.match(r)||(r.mode==='navigate'?await caches.match('/'):null)||Response.error()));
});

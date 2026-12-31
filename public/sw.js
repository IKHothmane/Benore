// Réseau d'abord : le site reste à jour, le cache ne sert que hors connexion.
const CACHE='benore-v2';
const SHELL=['/','/style.css','/app.js','/products.js','/assets/collection-reference.webp','/assets/hero-illustration.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const r=e.request,url=new URL(r.url);
 // Jamais de cache pour les commandes, les messages, l'administration ni la vidéo.
 if(r.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/')||r.headers.has('range'))return;
 e.respondWith(fetch(r).then(res=>{if(res.status===200){const copy=res.clone();e.waitUntil(caches.open(CACHE).then(c=>c.put(r,copy)))}return res})
  .catch(async()=>await caches.match(r)||(r.mode==='navigate'?await caches.match(url.pathname.startsWith('/admin')?'/admin':'/'):null)||Response.error()));
});
// Notifications de l'administration : affichées même application fermée ou session expirée.
self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('Nouvelle commande',{body:'Une nouvelle commande est arrivée. Ouvrez BENORE Admin pour la consulter.',icon:'/assets/icons/icon-192.png',badge:'/assets/icons/icon-192.png',tag:'admin-orders',renotify:true})));
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 e.waitUntil((async()=>{
  const url=new URL('/admin/orders',self.location.origin).href;
  const open=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).find(c=>new URL(c.url).pathname.startsWith('/admin'));
  if(open){try{await open.navigate(url);await open.focus();return}catch{}}
  await self.clients.openWindow(url);
 })());
});

const C='pitzkit-v18',FILES=['./','./index.html','./vendor/firebase-app-compat.js','./vendor/firebase-auth-compat.js','./vendor/firebase-database-compat.js','./vendor/firebase-messaging-compat.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
});
self.addEventListener('push',e=>{let j={};try{j=e.data.json()}catch(x){}const d=j.data||{},n=j.notification||{};
 e.waitUntil(self.registration.showNotification(d.title||n.title||'פיצקית',{body:d.body||n.body||'',icon:'icon-192.png',badge:'icon-192.png',dir:'rtl',lang:'he',tag:d.tag||('pz'+Date.now()),data:{url:'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{for(const w of ws)if('focus' in w)return w.focus();return clients.openWindow('./')}))});

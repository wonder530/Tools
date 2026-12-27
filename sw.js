// 離線快取：有網路時抓最新版，沒網路或 3 秒沒回應時用快取。新增工具時把資料夾加進 FILES。
const CACHE='tools-v11';
const FILES=['./','fit.js','version.js','manifest.webmanifest','icon-180.png','icon-512.png','qr/','qr/jsQR.js','watermark/','heic/heic.js','heic/worker.js','heic/libheif-bundle.js','yt-sub/','car-battle/','car-battle/tracker.js','car-battle/sim.js','car-battle/sprites.js'];

self.addEventListener('install',e=>{
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('tools-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
  const q=e.request,u=new URL(q.url);
  if(q.method!=='GET'||u.origin!==location.origin||!q.url.startsWith(self.registration.scope))return;
  const cached=()=>caches.match(q,{ignoreSearch:true});
  const net=fetch(q.url,{cache:'no-cache'}).then(async r=>{
    if(r.redirected&&q.mode==='navigate')return Response.redirect(r.url);
    if(r.ok&&!u.search){const c=await caches.open(CACHE);await c.put(q.url,r.clone())}
    return r;
  });
  e.waitUntil(net.catch(()=>{}));
  const slow=new Promise(ok=>setTimeout(ok,3000)).then(cached).then(r=>r||net);
  e.respondWith(Promise.race([net,slow]).catch(async()=>await cached()||Response.error()));
});

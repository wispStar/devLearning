// Only store the food application shell and immutable build files. Never cache API responses.
const cacheName="food-shell-__BUILD__";
const pages=["/food","/food/manage","/food/history","/food/share"];
const assets=/* manifest */[];
self.addEventListener("install",event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 await cache.addAll([...pages,...assets]);
 await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith("food-shell-")&&key!==cacheName)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
 const url=new URL(event.request.url);
 if(url.origin!==location.origin||event.request.method!=="GET"||(!pages.includes(url.pathname)&&!assets.includes(url.pathname)))return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName);
  return await cache.match(url.pathname)||fetch(event.request);
 })());
});
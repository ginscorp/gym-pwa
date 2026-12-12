/* The production build prepends the immutable asset manifest. In source preview, no SW is installed. */
if (typeof RELEASE === "undefined") throw new Error("Build the PWA before installing its worker.");

const CORE="gins-gym-core-"+RELEASE.release;
const OPTIONAL="gins-gym-optional-"+RELEASE.release;
const INDEX=RELEASE.base+"index.html";
const coreFiles=new Map(RELEASE.core.map(item=>[item.url,item]));
const optionalFiles=new Map(RELEASE.optional.map(item=>[item.url,item]));

async function checkedResponse(item) {
  const response=await fetch(item.url,{cache:"no-store",redirect:"error",credentials:"same-origin"});
  if(!response.ok || response.redirected || new URL(response.url).pathname!==item.url ||
    !response.headers.get("Content-Type")?.includes(item.type)) throw new Error("Unusable shell resource");
  const bytes=await crypto.subtle.digest("SHA-256",await response.clone().arrayBuffer());
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  if(hash!==item.sha256) throw new Error("Mismatch in shell resource");
  return response;
}
self.addEventListener("install",event=>{
  event.waitUntil((async()=>{
    try {
      const cache=await caches.open(CORE);
      await Promise.all(RELEASE.core.map(async item=>cache.put(item.url,await checkedResponse(item))));
    } catch(error) {
      await caches.delete(CORE);
      throw error;
    }
    for(const client of await clients.matchAll({type:"window",includeUncontrolled:true})) {
      client.postMessage({type:"UPDATE_READY",release:RELEASE.release});
    }
  })());
});
// Keep earlier caches and their immutable paths while clients may still need them.
async function isWindowSafe(client,challenge) {
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const timeout=setTimeout(()=>{channel.port1.close();resolve(false);},1800);
    channel.port1.onmessage=event=>{
      clearTimeout(timeout);channel.port1.close();
      resolve(event.data?.challenge===challenge && event.data.safe===true);
    };
    client.postMessage({type:"CHECK_UPDATE_SAFETY",challenge},[channel.port2]);
  });
}
let chartCacheRequest;
function cacheChart() {
  if (!chartCacheRequest) chartCacheRequest=(async()=>{
    const item=RELEASE.optional.find(asset=>asset.url.endsWith("/vendor/chart.umd.js"));
    if (!item) return false;
    const cache=await caches.open(OPTIONAL);
    if (!await cache.match(item.url)) await cache.put(item.url,await checkedResponse(item));
    return true;
  })().catch(()=>false).finally(()=>{chartCacheRequest=null;});
  return chartCacheRequest;
}
self.addEventListener("message",event=>{
  if (event.data?.type==="PREPARE_CHART") {
    event.waitUntil(cacheChart().then(cached=>event.ports[0]?.postMessage({cached,release:RELEASE.release})));
    return;
  }
  if(event.data?.type==="GET_CORE_STATUS") {
    event.waitUntil((async()=>{
      const names=await caches.keys();
      event.ports[0]?.postMessage({ready:names.includes(CORE),release:RELEASE.release});
    })());
  }
  if(event.data?.type!=="APPLY_UPDATE") return;
  event.waitUntil((async()=>{
    const windows=await clients.matchAll({type:"window",includeUncontrolled:true});
    const ids=windows.map(window=>window.id).sort().join("|");
    const challenge=crypto.randomUUID();
    const safe=windows.length && event.source && windows.some(client=>client.id===event.source.id) &&
      (await Promise.all(windows.map(client=>isWindowSafe(client,challenge)))).every(Boolean);
    const latest=(await clients.matchAll({type:"window",includeUncontrolled:true})).map(client=>client.id).sort().join("|");
    if (!safe || latest!==ids) {
      event.ports[0]?.postMessage({ok:false});return;
    }
    await self.skipWaiting();
    event.ports[0]?.postMessage({ok:true});
  })());
});

self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=="GET" || url.origin!==location.origin || url.pathname==="/login" ||
    /^\/(api|auth|sso)(\/|$)/.test(url.pathname)) return;
  if(event.request.mode==="navigate" && ["/","/index.html"].includes(url.pathname)) {
    event.respondWith((async()=>{
      const cache=await caches.open(CORE);
      try {
        // Online navigation still goes through the gateway; use this worker's own version after authorization.
        const response=await fetch(event.request,{cache:"no-cache",signal:AbortSignal.timeout(1600)});
        if(response.redirected || !response.ok || new URL(response.url).origin!==location.origin) return response;
        return await cache.match(INDEX) || response;
      } catch {
        return await cache.match(INDEX) || Response.error();
      }
    })());return;
  }
  const item=coreFiles.get(url.pathname) || optionalFiles.get(url.pathname);
  if(!item) {
    const match=/^\/assets\/([a-f0-9]{20})\//.exec(url.pathname);
    if (!match || match[1]===RELEASE.release || url.search) return;
    const release=match[1];
    // Prior assets were verified by the worker that populated their release cache.
    event.respondWith((async()=>{
      for (const cacheName of ["gins-gym-core-"+release,"gins-gym-optional-"+release]) {
        const cached=await caches.match(event.request,{cacheName});
        if (cached) return cached;
      }
      return fetch(event.request);
    })());
    return;
  }
  event.respondWith((async()=>{
    const cache=await caches.open(coreFiles.has(url.pathname)?CORE:OPTIONAL);
    const cached=await cache.match(item.url);
    if(cached) return cached;
    try {
      const response=await checkedResponse(item);
      await cache.put(item.url,response.clone());
      return response;
    } catch {return Response.error();}
  })());
});

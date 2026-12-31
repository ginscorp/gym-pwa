import { uiText } from "./ui-language.js";
function ask(worker, message, timeout=2500) {
  return new Promise(resolve=>{
    const channel=new MessageChannel();
    const timer=setTimeout(()=>{channel.port1.close();resolve(null);},timeout);
    channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data);};
    try {worker.postMessage(message,[channel.port2]);}
    catch {clearTimeout(timer);channel.port1.close();resolve(null);}
  });
}

export async function setupPwa({safe,ready,flush,compatible,show,chartReady}) {
  if (!("serviceWorker" in navigator) || !new URL(import.meta.url).pathname.startsWith("/assets/")) return;
  navigator.serviceWorker.addEventListener("message",event=>{
    if (event.data?.type==="CHECK_UPDATE_SAFETY") {
      event.ports[0]?.postMessage({challenge:event.data.challenge,safe:safe()});
    }
    if (event.data?.type==="UPDATE_READY") offer();
  });
  const registration=await navigator.serviceWorker.register("/sw.js",{updateViaCache:"none"});
  function offer() {
    if (navigator.serviceWorker.controller && registration.waiting) show(uiText("Доступно обновление", "Update available"),apply);
  }
  async function apply() {
    if (!safe()) {show(uiText("Обновление доступно после тренировки", "Update available after your workout"),apply);return;}
    await flush();
    if (!await compatible()) {show(uiText("Не удалось проверить совместимость обновления", "Could not check update compatibility"),apply);return;}
    const waiting=registration.waiting;
    if (!waiting) return;
    const result=await ask(waiting,{type:"APPLY_UPDATE"},3600);
    if (!result?.ok) {show(uiText("Закрой другие вкладки Gym и повтори после тренировки", "Close other Gym tabs and retry after your workout"),apply);return;}
    show(uiText("Обновление применено. Открыть новую версию", "Updated. Open the new version"),()=>{
      if (safe()) location.reload();
      else show(uiText("Обновление доступно после тренировки", "Update available after your workout"),()=>{if (safe()) location.reload();});
    });
  }
  registration.addEventListener("updatefound",()=>{
    const worker=registration.installing;
    worker?.addEventListener("statechange",()=>{
      if(worker.state==="installed") {offer();publishStatus(); }
    });
  });
  async function publishStatus() {
    const controlled=navigator.serviceWorker.controller;
    const status=controlled && await ask(controlled,{type:"GET_CORE_STATUS"});
    ready(Boolean(status?.ready));
  }
  const warm=async()=>{
    const {active}=await navigator.serviceWorker.ready;
    if (!active) return;
    const result=await ask(active,{type:"PREPARE_CHART"},12000);
    chartReady?.(!!result?.cached && new URL(import.meta.url).pathname.startsWith("/assets/"+result.release+"/"));
  };
  const prepare=()=>warm().catch(()=>chartReady?.(false));
  offer();
  await publishStatus();
  prepare();
  window.addEventListener("online",prepare);
  navigator.serviceWorker.addEventListener("controllerchange",prepare);
  // The user's explicit action is the only reload path.
  navigator.serviceWorker.addEventListener("controllerchange",publishStatus);
  registration.update().catch(()=>{});
}

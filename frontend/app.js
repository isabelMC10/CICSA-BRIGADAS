// frontend/app.js
const API_BASE = location.origin;
const API_TOKEN = "supersecreto";   // Debe coincidir con backend

const els = {
  technician: document.getElementById("technician"),
  ticket: document.getElementById("ticket"),
  notes: document.getElementById("notes"),
  gps: document.getElementById("gps"),
  netv: document.getElementById("netv"),
  queueCount: document.getElementById("queueCount"),
  log: document.getElementById("log"),
};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

// --- Estado de red ---
function updateNet(){ els.netv.textContent = navigator.onLine ? "online" : "offline"; }
window.addEventListener("online", ()=>{ updateNet(); trySync(); });
window.addEventListener("offline", updateNet);
updateNet();

// --- Geolocalización ---
let lastPosition = null;
if ("geolocation" in navigator) {
  navigator.geolocation.watchPosition(
    p => {
      lastPosition = p;
      const acc = p.coords.accuracy ? `±${Math.round(p.coords.accuracy)}m` : "";
      els.gps.textContent = `GPS: ${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)} ${acc}`;
      els.gps.style.background = "#bbf7d0"; // verde
    },
    err => {
      let msg = "GPS: error";
      if (err.code === 1) msg = "GPS: permiso denegado";
      if (err.code === 2) msg = "GPS: posición no disponible";
      if (err.code === 3) msg = "GPS: timeout";
      els.gps.textContent = msg;
      els.gps.style.background = "#fecaca"; // rojo
    },
    { enableHighAccuracy:true, maximumAge:5000, timeout:8000 }
  );
} else {
  els.gps.textContent = "GPS no disponible";
  els.gps.style.background = "#fde68a"; // amarillo
}

// --- IndexedDB cola local ---
const DB_NAME = "cicsa_mvp_db"; const STORE = "queue";
let db;
const openReq = indexedDB.open(DB_NAME, 1);
openReq.onupgradeneeded = ()=> {
  const d = openReq.result;
  if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath:"id", autoIncrement:true });
};
openReq.onsuccess = ()=> { db = openReq.result; refreshQueueCount(); };

function addToQueue(obj){ return new Promise((res,rej)=>{ const tx=db.transaction(STORE,"readwrite"); tx.objectStore(STORE).add(obj); tx.oncomplete=()=>{refreshQueueCount();res();}; tx.onerror=()=>rej(tx.error);}); }
function readAllQueue(){ return new Promise((res,rej)=>{ const tx=db.transaction(STORE,"readonly"); const rq=tx.objectStore(STORE).getAll(); rq.onsuccess=()=>res(rq.result); rq.onerror=()=>rej(rq.error);}); }
function clearQueue(){ return new Promise((res,rej)=>{ const tx=db.transaction(STORE,"readwrite"); tx.objectStore(STORE).clear(); tx.oncomplete=()=>{refreshQueueCount();res();}; tx.onerror=()=>rej(tx.error);}); }

function refreshQueueCount(){ readAllQueue().then(items=>{ els.queueCount.textContent = items.length; renderLog(items.slice(-10)); }); }
function renderLog(items){ els.log.innerHTML = items.map(i=>`<div>${i.status} • ${i.ticket_id} • ${new Date(i.client_ts).toLocaleString()} • ${i.lat.toFixed(5)}, ${i.lon.toFixed(5)}</div>`).join("") || "<i>Sin registros</i>"; }

// --- Envío de estados ---
async function sendStatus(status){
  const technician_code = (els.technician.value||"").trim();
  const ticket_id = (els.ticket.value||"").trim();
  if(!technician_code || !ticket_id) { alert("Completa Técnico y Ticket."); return; }
  if(!lastPosition){ alert("⚠️ Sin GPS aún. Verifica permisos o activa ubicación."); return; }

  const payload = {
    technician_code, ticket_id, status,
    lat: lastPosition.coords.latitude,
    lon: lastPosition.coords.longitude,
    accuracy_m: lastPosition.coords.accuracy || null,
    client_ts: new Date().toISOString(),
    notes: (els.notes.value||"").trim() || null
  };

  await addToQueue(payload);
  if (navigator.onLine) await trySync(); else alert("Guardado OFFLINE. Se sincroniza al volver la red.");
}

// --- Sincronización ---
async function trySync(){
  if(!navigator.onLine) return;
  const items = await readAllQueue();
  if(!items.length) return;

  try{
    const res = await fetch(API_BASE + "/api/events/bulk", {
      method: "POST",
      headers: {"Content-Type":"application/json", "X-API-Token": API_TOKEN},
      body: JSON.stringify({ events: items })
    });
    if(!res.ok) throw new Error(await res.text());
    await clearQueue();
    console.log("Sincronizado:", await res.json());
  }catch(e){ console.warn("Sync falló:", e.message); }
}
function syncNow(){ trySync().then(()=>alert("Sync ejecutado")); }

// --- Arranque ---
window.addEventListener("load", ()=>{ if(navigator.onLine) trySync(); setInterval(trySync, 20000); });

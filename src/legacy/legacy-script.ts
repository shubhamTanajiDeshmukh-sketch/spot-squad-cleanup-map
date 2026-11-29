// @ts-nocheck
// Original SpotLess page behaviour, run once after the markup mounts.
export function runSpotlessScript(api) {
let tasks = [];
let overview = null;
let filterStatus = "all";
let cameraStream = null;
let capturedPhoto = "";
let capturedAt = 0;
let locationData = null;

const taskList = document.getElementById("taskList");
const toast = document.getElementById("toast");
function showToast(message){
  toast.textContent = message; toast.classList.add("show");
  clearTimeout(showToast.timer); showToast.timer = setTimeout(()=>toast.classList.remove("show"),3200);
}
function saveTasks(){}
function statusClass(status){return "status-"+status.replaceAll(" ","-");}
function renderTasks(){
  taskList.innerHTML = "";
  const shown = tasks.filter(t => filterStatus==="all" || t.status===filterStatus);
  if(!shown.length){taskList.innerHTML='<div class="task-item"><div></div><div><h4>No spots in this filter</h4><p>Try another status or report a new spot.</p></div></div>';return;}
  shown.forEach(t=>{
    const el=document.createElement("article");el.className="task-item";
    el.innerHTML=`<span class="task-status-dot ${t.color}"></span><div><h4>${escapeHTML(t.title)}</h4><p>${escapeHTML(t.place)}</p>${t.status==="Active"?`<button class="task-action" data-accept="${t.id}">Accept task →</button>`:""}</div><span class="status-pill ${statusClass(t.status)}">${t.status}</span>`;
    taskList.appendChild(el);
  });
}
function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
renderTasks();
document.getElementById("statusFilters").addEventListener("click",e=>{
  const btn=e.target.closest("[data-filter]");if(!btn)return;
  filterStatus=btn.dataset.filter;
  document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b===btn));
  renderTasks();drawMap();
});
taskList.addEventListener("click",e=>{
  const accept=e.target.closest("[data-accept]");
  if(accept) api.go("/dashboard");
});
function updateStats(){
  if(!overview)return;const st=overview.stats;
  document.getElementById("statReports").textContent=st.reports;
  document.getElementById("statCleared").textContent=st.cleaned;
  document.getElementById("statVolunteers").textContent=st.volunteers;
  document.getElementById("statWaste").innerHTML=`${st.wasteKg} <small>kg</small>`;
  const card=document.querySelector(".leaderboard-card");
  card.querySelectorAll(".leader-row").forEach(r=>r.remove());
  const label=card.querySelector(".sample-label");
  const av=["🌻","🌿","🪴","♻️","🌱"],cls=["","lavender","yellow","",""];
  if(!overview.leaders.length) label.insertAdjacentHTML("beforebegin",'<div class="leader-row"><span class="rank">—</span><span class="leader-avatar">🌱</span><div class="leader-name"><strong>No verified cleanups yet</strong><small>Be the first this month</small></div></div>');
  overview.leaders.forEach((l,i)=>label.insertAdjacentHTML("beforebegin",`<div class="leader-row"><span class="rank">0${i+1}</span><span class="leader-avatar ${cls[i]}">${av[i]}</span><div class="leader-name"><strong>${escapeHTML(l.name)}</strong><small>This month</small></div><strong class="points">${l.points} <small>credits</small></strong></div>`));
}
let map=null,L=null,layer=null;
async function drawMap(){
  if(!overview)return;
  if(!map){
    L=await api.leaflet();const c=document.getElementById("mapCanvas");c.innerHTML="";
    map=L.map(c,{scrollWheelZoom:false}).setView([20.59,78.96],4);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap"}).addTo(map);
    layer=L.layerGroup().addTo(map);
  }
  layer.clearLayers();
  const pins=overview.pins.filter(p=>p.color&&(filterStatus==="all"||label(p.status)===filterStatus));
  pins.forEach(p=>L.marker([p.lat,p.lng],{icon:L.divIcon({className:"",html:`<div class="sl-pin ${p.color}"></div>`,iconSize:[22,22]})}).bindPopup(`<strong>${escapeHTML(p.title)}</strong><br>${escapeHTML(p.category)} · ${label(p.status)}`).addTo(layer));
  if(pins.length) map.fitBounds(L.latLngBounds(pins.map(p=>[p.lat,p.lng])).pad(.2),{maxZoom:15});
}
function label(st){return st==="pending"||st==="verified"?"Active":st==="assigned"?"Assigned":st==="in_progress"?"In progress":"Cleared";}
async function load(){
  try{overview=await api.overview();}catch(e){showToast("Could not load live data.");return;}
  tasks=overview.pins.map(p=>({id:p.id,title:p.title,place:`${p.category} · ${new Date(p.created_at).toLocaleDateString()}`,status:label(p.status),color:p.color}));
  renderTasks();updateStats();drawMap();
}
load();
const modal=document.getElementById("reportModal");
function openModal(){modal.classList.add("open");modal.setAttribute("aria-hidden","false");document.body.style.overflow="hidden";}
function closeModal(){modal.classList.remove("open");modal.setAttribute("aria-hidden","true");document.body.style.overflow="";stopCamera();}
async function openGated(){if(!(await api.signedIn())){showToast("Please sign in to report a spot.");setTimeout(()=>api.go("/auth"),900);return;}openModal();}
document.querySelectorAll("[data-open-report]").forEach(b=>b.addEventListener("click",openGated));
if(location.hash==="#report")openGated();
api.signedIn().then(ok=>{document.getElementById("navAccount").textContent=ok?"Dashboard":"Sign in";});
document.getElementById("closeModal").addEventListener("click",closeModal);
modal.addEventListener("click",e=>{if(e.target===modal)closeModal();});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal();});
function stopCamera(){if(cameraStream){cameraStream.getTracks().forEach(t=>t.stop());cameraStream=null;}document.getElementById("cameraVideo").hidden=true;document.getElementById("capturePhoto").disabled=true;}
document.getElementById("startCamera").addEventListener("click",async()=>{
  const video=document.getElementById("cameraVideo"), placeholder=document.getElementById("cameraPlaceholder"), status=document.getElementById("cameraStatus");
  if(!navigator.mediaDevices?.getUserMedia){status.textContent="Camera unavailable. Use HTTPS or localhost.";showToast("Camera access needs a supported browser and secure context.");return;}
  try{cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});video.srcObject=cameraStream;video.hidden=false;placeholder.hidden=true;document.getElementById("photoPreview").hidden=true;document.getElementById("capturePhoto").disabled=false;status.textContent="Camera ready — capture when set.";}
  catch(err){status.textContent="Camera permission denied or unavailable.";showToast("Allow camera permission, then try again.");}
});
document.getElementById("capturePhoto").addEventListener("click",()=>{
  const video=document.getElementById("cameraVideo"),canvas=document.getElementById("cameraCanvas"),preview=document.getElementById("photoPreview");
  if(!cameraStream||!video.videoWidth){showToast("Open the camera first.");return;}
  canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext("2d").drawImage(video,0,0);
  const sc=Math.min(1,1280/video.videoWidth);canvas.width=Math.round(video.videoWidth*sc);canvas.height=Math.round(video.videoHeight*sc);canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);capturedPhoto=canvas.toDataURL("image/jpeg",.8);capturedAt=Date.now();preview.src=capturedPhoto;preview.hidden=false;video.hidden=true;
  document.getElementById("cameraPlaceholder").hidden=true;document.getElementById("cameraStatus").textContent="Live photo captured.";
  stopCamera();
});
document.getElementById("getLocation").addEventListener("click",()=>{
  const label=document.getElementById("locationText");
  if(!navigator.geolocation){label.textContent="Geolocation not supported by this browser.";return;}
  label.textContent="Requesting location permission…";
  navigator.geolocation.getCurrentPosition(pos=>{
    locationData={lat:pos.coords.latitude,lon:pos.coords.longitude,accuracy:Math.round(pos.coords.accuracy)};
    label.textContent=`${locationData.lat.toFixed(5)}, ${locationData.lon.toFixed(5)} · accuracy ±${locationData.accuracy} m · ${new Date().toLocaleString()}`;
  },err=>{label.textContent="Location unavailable. Check browser permission and try again.";showToast("Could not access location. Allow location and try again.");},{enableHighAccuracy:true,timeout:12000});
});
document.getElementById("reportForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const title=document.getElementById("spotTitle").value.trim();
  const type=document.getElementById("wasteType").value;
  if(title.length<3){showToast("Add a short description (3+ characters).");return;}
  if(!capturedPhoto){showToast("Take a live photo first.");return;}
  if(!locationData){showToast("Tap Get location first.");return;}
  const btn=e.submitter;if(btn)btn.disabled=true;
  try{
    await api.submit({title,category:type,lat:locationData.lat,lng:locationData.lon,accuracy:locationData.accuracy,capturedAt,photo:capturedPhoto});
    document.getElementById("reportForm").reset();capturedPhoto="";locationData=null;document.getElementById("locationText").textContent="Not captured yet";document.getElementById("cameraStatus").textContent="No photo captured";document.getElementById("photoPreview").hidden=true;document.getElementById("cameraPlaceholder").hidden=false;
    closeModal();showToast("Report submitted! Track it in your dashboard.");await load();document.getElementById("ecomap").scrollIntoView({behavior:"smooth"});
  }catch(err){showToast(String(err?.message||err).replace(/^Error:\s*/,""));}
  finally{if(btn)btn.disabled=false;}
});
document.getElementById("locateBtn").addEventListener("click",()=>{
  if(!navigator.geolocation){showToast("This browser does not support location.");return;}
  navigator.geolocation.getCurrentPosition(pos=>{if(map)map.setView([pos.coords.latitude,pos.coords.longitude],14);showToast("Showing spots around you.");},()=>showToast("Location permission was not available."),{timeout:10000});
});
document.getElementById("joinBtn").addEventListener("click",()=>api.go("/dashboard"));
document.getElementById("adoptBtn").addEventListener("click",()=>api.go("/dashboard"));
document.getElementById("menuToggle").addEventListener("click",()=>document.getElementById("mainNav").classList.toggle("open"));
document.querySelectorAll("#mainNav a").forEach(a=>a.addEventListener("click",()=>document.getElementById("mainNav").classList.remove("open")));

}

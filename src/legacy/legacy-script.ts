// @ts-nocheck
// Original SpotLess page behaviour, run once after the markup mounts.
export function runSpotlessScript() {
const initialTasks = [
  {id:1,title:"Garbage near Central Market",place:"Central Market · 0.8 km away",status:"Active",type:"Mixed waste"},
  {id:2,title:"Plastic waste beside bus stop",place:"North Colony · 1.4 km away",status:"Assigned",type:"Plastic"},
  {id:3,title:"Litter along River Road",place:"River Road · 2.1 km away",status:"In progress",type:"Mixed waste"},
  {id:4,title:"Park entrance cleanup",place:"Green Park · 0.6 km away",status:"Cleared",type:"General waste"}
];
let tasks = JSON.parse(localStorage.getItem("spotlessTasks") || "null") || initialTasks;
let filterStatus = "all";
let cameraStream = null;
let capturedPhoto = "";
let locationData = null;

const taskList = document.getElementById("taskList");
const toast = document.getElementById("toast");
function showToast(message){
  toast.textContent = message; toast.classList.add("show");
  clearTimeout(showToast.timer); showToast.timer = setTimeout(()=>toast.classList.remove("show"),3200);
}
function saveTasks(){localStorage.setItem("spotlessTasks",JSON.stringify(tasks));}
function statusClass(status){return "status-"+status.replaceAll(" ","-");}
function renderTasks(){
  taskList.innerHTML = "";
  const shown = tasks.filter(t => filterStatus==="all" || t.status===filterStatus);
  if(!shown.length){taskList.innerHTML='<div class="task-item"><div></div><div><h4>No spots in this filter</h4><p>Try another status or report a new spot.</p></div></div>';return;}
  shown.forEach(t=>{
    const el=document.createElement("article");el.className="task-item";
    el.innerHTML=`<span class="task-status-dot ${t.status==="Active"?"red":t.status==="Assigned"?"orange":t.status==="In progress"?"blue":"green"}"></span><div><h4>${escapeHTML(t.title)}</h4><p>${escapeHTML(t.place)}</p>${t.status==="Active"?`<button class="task-action" data-accept="${t.id}">Accept task →</button>`:t.status==="Assigned"?`<button class="task-action" data-progress="${t.id}">Start cleanup →</button>`:t.status==="In progress"?`<button class="task-action" data-clear="${t.id}">Submit after photo →</button>`:""}</div><span class="status-pill ${statusClass(t.status)}">${t.status}</span>`;
    taskList.appendChild(el);
  });
}
function escapeHTML(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
renderTasks();
document.getElementById("statusFilters").addEventListener("click",e=>{
  const btn=e.target.closest("[data-filter]");if(!btn)return;
  filterStatus=btn.dataset.filter;
  document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b===btn));
  renderTasks();
});
taskList.addEventListener("click",e=>{
  const accept=e.target.closest("[data-accept]"), progress=e.target.closest("[data-progress]"), clear=e.target.closest("[data-clear]");
  if(accept){const t=tasks.find(x=>x.id===+accept.dataset.accept);t.status="Assigned";showToast("Task accepted in this demo. Thank you for stepping up!");}
  if(progress){const t=tasks.find(x=>x.id===+progress.dataset.progress);t.status="In progress";showToast("Cleanup started. Remember to follow local safety guidance.");}
  if(clear){const t=tasks.find(x=>x.id===+clear.dataset.clear);t.status="Cleared";showToast("Demo spot marked cleared. A real version should verify an after-photo first.");}
  saveTasks();renderTasks();updateStats();
});
function updateStats(){
  document.getElementById("statReports").textContent=24+Math.max(0,tasks.length-initialTasks.length);
  document.getElementById("statCleared").textContent=16+tasks.filter(t=>t.status==="Cleared" && !initialTasks.some(i=>i.id===t.id)).length;
}
const modal=document.getElementById("reportModal");
function openModal(){modal.classList.add("open");modal.setAttribute("aria-hidden","false");document.body.style.overflow="hidden";}
function closeModal(){modal.classList.remove("open");modal.setAttribute("aria-hidden","true");document.body.style.overflow="";stopCamera();}
document.querySelectorAll("[data-open-report]").forEach(b=>b.addEventListener("click",openModal));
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
  capturedPhoto=canvas.toDataURL("image/jpeg",.82);preview.src=capturedPhoto;preview.hidden=false;video.hidden=true;
  document.getElementById("cameraPlaceholder").hidden=true;document.getElementById("cameraStatus").textContent="Photo captured for this demo.";
  stopCamera();
});
document.getElementById("getLocation").addEventListener("click",()=>{
  const label=document.getElementById("locationText");
  if(!navigator.geolocation){label.textContent="Geolocation not supported by this browser.";return;}
  label.textContent="Requesting location permission…";
  navigator.geolocation.getCurrentPosition(pos=>{
    locationData={lat:pos.coords.latitude,lon:pos.coords.longitude,accuracy:Math.round(pos.coords.accuracy)};
    label.textContent=`${locationData.lat.toFixed(5)}, ${locationData.lon.toFixed(5)} · accuracy ±${locationData.accuracy} m · ${new Date().toLocaleString()}`;
  },err=>{label.textContent="Location unavailable. Check browser permission and try again.";showToast("Could not access location. You can still explore the demo.");},{enableHighAccuracy:true,timeout:12000});
});
document.getElementById("reportForm").addEventListener("submit",e=>{
  e.preventDefault();
  const title=document.getElementById("spotTitle").value.trim();
  const type=document.getElementById("wasteType").value;
  if(!title)return;
  const newTask={id:Date.now(),title,place:locationData?`${locationData.lat.toFixed(4)}, ${locationData.lon.toFixed(4)} · just reported`:"Location not captured · just reported",status:"Active",type,photo:capturedPhoto||null,coordinates:locationData};
  tasks.unshift(newTask);saveTasks();filterStatus="all";document.querySelectorAll(".filter").forEach(b=>b.classList.toggle("active",b.dataset.filter==="all"));renderTasks();updateStats();
  document.getElementById("reportForm").reset();capturedPhoto="";locationData=null;document.getElementById("locationText").textContent="Not captured yet";document.getElementById("cameraStatus").textContent="No photo captured";document.getElementById("photoPreview").hidden=true;document.getElementById("cameraPlaceholder").hidden=false;
  closeModal();showToast("Demo report added to EcoMap task board.");document.getElementById("ecomap").scrollIntoView({behavior:"smooth"});
});
document.getElementById("locateBtn").addEventListener("click",()=>{
  if(!navigator.geolocation){showToast("This browser does not support location.");return;}
  navigator.geolocation.getCurrentPosition(pos=>{showToast(`Your location: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}. Demo map pins are illustrative.`);},()=>showToast("Location permission was not available."),{timeout:10000});
});
document.getElementById("joinBtn").addEventListener("click",()=>showToast("Volunteer registration is a demo interaction. Add a backend to register real volunteers."));
document.getElementById("adoptBtn").addEventListener("click",()=>showToast("Adopt-a-Spot can be connected to volunteer groups in the next build."));
document.getElementById("menuToggle").addEventListener("click",()=>document.getElementById("mainNav").classList.toggle("open"));
document.querySelectorAll("#mainNav a").forEach(a=>a.addEventListener("click",()=>document.getElementById("mainNav").classList.remove("open")));

}

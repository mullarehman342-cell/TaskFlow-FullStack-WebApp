const $ = (id) => document.getElementById(id);
let csrfToken = window.TASKFLOW_CSRF;
let editingTaskId = null;
let tasks = [];
let authMode = "login";

async function api(path, options = {}) {
  const headers = {"Content-Type":"application/json", ...(options.headers || {})};
  if (options.method && options.method !== "GET") headers["X-CSRF-Token"] = csrfToken;
  const response = await fetch(path, {...options, headers, credentials:"same-origin"});
  const data = await response.json().catch(() => ({}));
  if (data.csrf_token) csrfToken = data.csrf_token;
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
function message(id, text, success=false) {
  const el=$(id); el.textContent=text; el.classList.toggle("success",success);
}
function setAuthMode(mode) {
  authMode=mode;
  const register=mode==="register";
  $("auth-title").textContent=register?"Create your account":"Welcome back";
  $("auth-subtitle").textContent=register?"Start organizing your work today.":"Sign in to continue to your workspace.";
  $("name-wrap").classList.toggle("hidden",!register);
  $("name").required=register;
  $("password").autocomplete=register?"new-password":"current-password";
  $("auth-submit").innerHTML=register?"Create account <span>→</span>":"Sign in <span>→</span>";
  $("switch-copy").innerHTML=register?'Already have an account? <button type="button" id="switch-auth">Sign in</button>':'New to TaskFlow? <button type="button" id="switch-auth">Create an account</button>';
  $("switch-auth").addEventListener("click",()=>setAuthMode(register?"login":"register"));
  message("auth-message","");
}
$("switch-auth").addEventListener("click",()=>setAuthMode("register"));
$("auth-form").addEventListener("submit",async e=>{
  e.preventDefault(); message("auth-message","");
  const payload={email:$("email").value.trim(),password:$("password").value};
  if(authMode==="register") payload.name=$("name").value.trim();
  try { await api(authMode==="register"?"/api/register":"/api/login",{method:"POST",body:JSON.stringify(payload)}); await showApp(); }
  catch(err){message("auth-message",err.message);}
});
async function showApp(){
  $("auth-view").classList.add("hidden"); $("app-view").classList.remove("hidden");
  const me=await api("/api/me"); $("user-name").textContent=me.user?.name||"there";
  await refresh();
}
async function showAuth(){
  $("app-view").classList.add("hidden"); $("auth-view").classList.remove("hidden"); $("password").value="";
}
async function refresh(){
  const [taskData,stats]=await Promise.all([api("/api/tasks"),api("/api/stats")]);
  tasks=taskData.tasks;
  $("stat-total").textContent=stats.total;$("stat-pending").textContent=stats.pending;
  $("stat-progress").textContent=stats.in_progress;$("stat-completed").textContent=stats.completed;
  renderTasks();
}
function escapeHTML(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function renderTasks(){
  const query=$("search").value.toLowerCase(); const status=$("filter-status").value;
  const visible=tasks.filter(t=>(status==="All"||t.status===status)&&`${t.title} ${t.description}`.toLowerCase().includes(query));
  $("task-list").innerHTML=visible.length?visible.map(t=>`<article class="task-item">
    <button class="task-check ${t.status==="Completed"?"done":""}" data-action="complete" data-id="${t.id}" aria-label="Toggle completion">${t.status==="Completed"?"✓":""}</button>
    <div class="task-main"><strong>${escapeHTML(t.title)}</strong>${t.description?`<p>${escapeHTML(t.description)}</p>`:""}
    <div class="task-meta"><span class="pill ${t.priority.toLowerCase()}">${t.priority} priority</span><span class="pill ${t.status==="Completed"?"completed":""}">${t.status}</span>${t.due_date?`<span class="pill">Due ${escapeHTML(t.due_date)}</span>`:""}</div></div>
    <div class="task-actions"><button class="icon-btn" data-action="edit" data-id="${t.id}" aria-label="Edit task">✎</button><button class="icon-btn" data-action="delete" data-id="${t.id}" aria-label="Delete task">⌫</button></div></article>`).join(""):'<div class="empty-state">No tasks found. Add a task to get started.</div>';
}
$("search").addEventListener("input",renderTasks);$("filter-status").addEventListener("change",renderTasks);
$("task-list").addEventListener("click",async e=>{
  const btn=e.target.closest("button[data-action]");if(!btn)return;
  const id=Number(btn.dataset.id);const task=tasks.find(t=>t.id===id);if(!task)return;
  try{
    if(btn.dataset.action==="delete"){if(!confirm("Delete this task?"))return;await api(`/api/tasks/${id}`,{method:"DELETE"});}
    if(btn.dataset.action==="complete"){await api(`/api/tasks/${id}`,{method:"PATCH",body:JSON.stringify({status:task.status==="Completed"?"Pending":"Completed"})});}
    if(btn.dataset.action==="edit")openDialog(task);
    if(btn.dataset.action!=="edit")await refresh();
  }catch(err){alert(err.message);}
});
function openDialog(task=null){
  editingTaskId=task?.id??null;$("dialog-title").textContent=task?"Edit task":"Create a task";
  $("task-title").value=task?.title||"";$("task-description").value=task?.description||"";
  $("task-priority").value=task?.priority||"Medium";$("task-due").value=task?.due_date||"";
  $("task-status").value=task?.status||"Pending";$("status-wrap").classList.toggle("hidden",!task);
  message("task-message","");$("task-dialog").showModal();
}
$("new-task-btn").addEventListener("click",()=>openDialog());
$("close-dialog").addEventListener("click",()=>$("task-dialog").close());
$("task-form").addEventListener("submit",async e=>{
  e.preventDefault();const payload={title:$("task-title").value.trim(),description:$("task-description").value.trim(),priority:$("task-priority").value,due_date:$("task-due").value||null};
  if(editingTaskId)payload.status=$("task-status").value;
  try{await api(editingTaskId?`/api/tasks/${editingTaskId}`:"/api/tasks",{method:editingTaskId?"PATCH":"POST",body:JSON.stringify(payload)});$("task-dialog").close();await refresh();}
  catch(err){message("task-message",err.message);}
});
$("logout-btn").addEventListener("click",async()=>{try{await api("/api/logout",{method:"POST"});await showAuth();}catch(err){alert(err.message);}});
(async()=>{try{const me=await api("/api/me");if(me.authenticated)await showApp();}catch(_){}})();

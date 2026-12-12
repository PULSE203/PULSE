const STOeventReminderE_KEY = "pulse_v1_data";

const defaultData = {
  name: "",
  lastName: "",
  profilePhoto: null,
  notifications: [],
  reminderHistory: [],
  tasks: [],
  events: [],
  sessions: [],
  transactions: [],
  goals: [],
  notes: [],
  timer: null
};

let currentUser = null;
let currentVersion = null;
let syncBlocked = false;
async function loadCloudData(user) {
  currentUser = null;

  const { data: row, error } = await supabaseClient
    .from("user_data")
    .select("data, version")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Erreur de chargement :", error);
    return false;
  }

  clearInterval(timerInterval);

  data = {
    ...structuredClone(defaultData),
    ...(row?.data || {})
  };

  currentUser = user;
currentVersion = row?.version ?? null;
syncBlocked = false;

  if (data.timer) {
    timerInterval = setInterval(renderTimer, 1000);
  }

    renderAll();
  updateSyncStatus();
  return true;
}
let data = structuredClone(defaultData);
let timerInterval = null;
let weekOffset = 0;
let mobileSelectedDay = (new Date().getDay() + 6) % 7;
const mobileMedia = window.matchMedia("(max-width: 768px)");
let editingEventId = null;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
function loadData(){try{return {...defaultData,...JSON.parse(localStorage.getItem(STORE_KEY)||"{}")}}catch{return {...defaultData}}}
let saveQueue = Promise.resolve();
let pendingSaves = 0;
function updateSyncStatus() {
  const status = document.getElementById("syncStatus");
  const text = document.getElementById("syncText");

  status.classList.remove("saved", "saving", "error");

  if (syncBlocked) {
    status.classList.add("error");
    text.textContent = "Erreur de sauvegarde";
  } else if (pendingSaves > 0) {
    status.classList.add("saving");
    text.textContent = "Sauvegarde en cours...";
  } else if (currentUser) {
    status.classList.add("saved");
    text.textContent = "Synchronisé";
  } else {
    text.textContent = "Connexion...";
  }
}

function save(refresh = true) {
  if (refresh) {
    renderAll();
  } else {
    renderNotifications();
  }

  if (!currentUser) return;

  if (syncBlocked) {
    alert("Sauvegarde bloquée. Exporte tes données avant de recharger la page.");
    return;
  }

  const userId = currentUser.id;
  const snapshot = structuredClone(data);
pendingSaves++;
updateSyncStatus();

  saveQueue = saveQueue.then(async () => {
    if (syncBlocked || currentUser?.id !== userId) return;

    const payload = {
      data: snapshot,
      updated_at: new Date().toISOString()
    };

    let result;

    if (currentVersion === null) {
      result = await supabaseClient
        .from("user_data")
        .insert({
          user_id: userId,
          ...payload,
          version: 1
        })
        .select("version")
        .single();
    } else {
      result = await supabaseClient
        .from("user_data")
        .update({
          ...payload,
          version: currentVersion + 1
        })
        .eq("user_id", userId)
        .eq("version", currentVersion)
        .select("version")
        .maybeSingle();
    }

    if (result.error) {
      throw result.error;
    }

    if (!result.data) {
      throw new Error("Conflit de synchronisation");
    }

    currentVersion = result.data.version;

    console.log("Données synchronisées ! Version :", currentVersion);

  }).catch(error => {
    syncBlocked = true;
updateSyncStatus();

    console.error("Erreur de synchronisation :", error);

    alert(
      "Sauvegarde bloquée : tes données ont peut-être été modifiées sur un autre appareil ou la connexion a échoué. Exporte tes données avant de recharger la page."
    );
    }).finally(() => {
    pendingSaves--;
updateSyncStatus();
  });
}
function id(){return crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random())}
function escapeHTML(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function money(n){return Number(n||0).toLocaleString("fr-FR",{style:"currency",currency:"EUR"})}
function dateLabel(v){if(!v)return "";return new Date(v+"T12:00:00").toLocaleDateString("fr-FR",{day:"2-digit",month:"long",year:"numeric"})}
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2300)}
function go(page) {
  $$(".page").forEach(p =>
    p.classList.toggle("active", p.id === "page-" + page)
  );

  $$(".nav-item[data-page], .mobile-nav-item[data-page]").forEach(b => {
  b.classList.toggle("active", b.dataset.page === page);
  });

  $("#pageName").textContent = ({
    dashboard: "Tableau de bord",
    schedule: "Emploi du temps",
    time: "Temps de travail",
    tasks: "Tâches",
    finance: "Finances",
    goals: "Objectifs",
    notes: "Notes",
    stats: "Statistiques",
    settings: "Paramètres"
  })[page] || page;

  $("#sidebar").classList.remove("open");

  renderAll();
  window.scrollTo(0, 0);

  if (page === "schedule") {
    updateCurrentTimeLine();

    setTimeout(() => {
      const line = $(".current-time-line");

      if (line) {
        line.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest"
        });
      }
    }, 150);
  }
}
$$("[data-page]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.page)));
$$("[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.go)));
$("#menuToggle").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
function taskMarkup(t,compact=false){return `<div class="task-row ${t.done?"done":""}"><input type="checkbox" data-task="${t.id}" ${t.done?"checked":""} aria-label="Terminer la tâche"><span class="task-text">${escapeHTML(t.title)}</span><span class="priority ${escapeHTML(t.priority)}">${escapeHTML(t.priority)}</span>${compact?"":`<button class="delete-btn" data-delete-task="${t.id}" aria-label="Supprimer">×</button>`}</div>`}
function renderTasks(){const list=$("#taskList"),dash=$("#dashTaskList");$("#taskCount").textContent=`${data.tasks.length} tâche${data.tasks.length>1?"s":""}`;list.classList.toggle("empty-state",!data.tasks.length);list.innerHTML=data.tasks.length?data.tasks.map(t=>taskMarkup(t)).join(""):"Tu n'as pas encore de tâche.";const pending=data.tasks.filter(t=>!t.done);dash.classList.toggle("empty-state",!pending.length);dash.innerHTML=pending.length?pending.slice(0,4).map(t=>taskMarkup(t,true)).join(""):"Aucune tâche en attente.";$$("[data-task]").forEach(el=>el.addEventListener("change",()=>{const t=data.tasks.find(x=>x.id===el.dataset.task);if(t){t.done=el.checked;save()}}));$$("[data-delete-task]").forEach(el=>el.addEventListener("click",()=>{data.tasks=data.tasks.filter(t=>t.id!==el.dataset.deleteTask);save()}));$("#dashTasks").innerHTML=`${data.tasks.filter(t=>t.done).length} <i>/ ${data.tasks.length}</i>`}
function localISODate(date){const d=new Date(date);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10)}
function mondayOf(date){const d=new Date(date);d.setHours(12,0,0,0);const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);return d}
function addDays(date,n){const d=new Date(date);d.setDate(d.getDate()+n);return d}
function renderWeek(){
  const monday=addDays(mondayOf(new Date()),weekOffset*7), sunday=addDays(monday,6);
  const fmt=d=>d.toLocaleDateString("fr-FR",{day:"2-digit",month:"2-digit"});
  const label=monday.getMonth()===sunday.getMonth()?`${monday.toLocaleDateString("fr-FR",{day:"numeric"})} – ${sunday.toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"})}`:`${fmt(monday)} – ${sunday.toLocaleDateString("fr-FR",{day:"numeric",month:"long",year:"numeric"})}`;
  $("#weekLabel").textContent=label;
  const days=Array.from({length:7},(_,i)=>addDays(monday,i));
  const isMobile = mobileMedia.matches;
  const visibleDays = isMobile
  ? [days[mobileSelectedDay]]
  : days;

$("#weekTable").classList.toggle("mobile-view", isMobile);

$("#mobileDays").innerHTML = days.map((d, i) => `
  <button
    type="button"
    class="mobile-day ${i === mobileSelectedDay ? "active" : ""}"
    data-mobile-day="${i}"
    aria-pressed="${i === mobileSelectedDay}"
  >
    ${d.toLocaleDateString("fr-FR", { weekday: "short" })}
    <strong>${d.getDate()}</strong>
  </button>
`).join("");

$("#mobileDayLabel").textContent =
  days[mobileSelectedDay].toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long"
  });

$$("[data-mobile-day]").forEach(button => {
  button.addEventListener("click", () => {
    mobileSelectedDay = Number(button.dataset.mobileDay);
    renderWeek();
  });
});
  $("#weekHead").innerHTML=`<tr><th class="hour-col">Heure</th>${visibleDays.map(d=>`<th>${d.toLocaleDateString("fr-FR",{weekday:"short"})}<small>${fmt(d)}</small></th>`).join("")}</tr>`;
  const today=localISODate(new Date());
   const toMinutes = time => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };

  const dayEvents = visibleDays.map(d => {
    const date = localISODate(d);

    const events = data.events
      .filter(e => e.date === date)
      .map(e => {
        const start = toMinutes(e.time || "00:00");
        const end = e.endTime
          ? toMinutes(e.endTime)
          : start + 60;

        return {
          ...e,
          start,
          end: Math.min(1440, Math.max(start + 1, end))
        };
      })
      .sort((a, b) => a.start - b.start);

    const groups = [];
let group = [];
let groupEnd = -1;

events.forEach(e => {
  if (group.length && e.start >= groupEnd) {
    groups.push(group);
    group = [];
    groupEnd = -1;
  }

  group.push(e);
  groupEnd = Math.max(groupEnd, e.end);
});

if (group.length) {
  groups.push(group);
}

groups.forEach(group => {
  const lanes = [];

  group.forEach(e => {
    let lane = lanes.findIndex(end => end <= e.start);

    if (lane === -1) lane = lanes.length;

    lanes[lane] = e.end;
    e.lane = lane;
  });

    group.forEach(e => {
    e.columns = Math.max(1, lanes.length);
  });
});

    return events;
  });

  $("#weekBody").innerHTML = Array.from(
    { length: 24 },
    (_, h) => `
      <tr>
        <th class="hour-cell">
          ${String(h).padStart(2, "0")}:00
        </th>

        ${visibleDays.map((d, i) => {
          const date = localISODate(d);

          const events = dayEvents[i].filter(
            e => Math.floor(e.start / 60) === h
          );

          return `
            <td class="${date === today ? "is-today" : ""}"
    data-date="${date}"
    data-hour="${h}">
              ${events.map(e => {
                const top = (e.start % 60) * 0.9;
                const height = (e.end - e.start) * 0.9;
                const width = 100 / e.columns;
                const left = e.lane * width;
                const color = /^#[0-9a-f]{6}$/i.test(e.color || "")
                 ? e.color
                 : "#469bff";
                

                return `
                  <button
                    class="calendar-event"
                    type="button"
                    data-calendar-event="${escapeHTML(e.id)}"
                    title="${escapeHTML(e.title)}"
                    style="
  --event-color: ${color};
  top: ${top}px;
                      height: ${height}px;
                      left: calc(${left}% + 3px);
                      width: calc(${width}% - 6px);
                    "
                  >
                    ${escapeHTML(e.title)}
                    <small>
                      ${escapeHTML(e.time || "")}
                      ${e.endTime ? " – " + escapeHTML(e.endTime) : ""}
                    </small>
                  </button>
                `;
              }).join("")}
            </td>
          `;
        }).join("")}
      </tr>
    `
  ).join("");
  $$("[data-calendar-event]").forEach(b=>b.addEventListener("click",()=>editEvent(b.dataset.calendarEvent)));
}
function updateCurrentTimeLine() {
  $$(".current-time-line").forEach(el => el.remove());

  const now = new Date();
  const hour = now.getHours();
  const minutes = now.getMinutes();

  const rows = $$("#weekBody tr");
  const row = rows[hour];

  if (!row) return;

  const cell = row.querySelector("td.is-today");

  if (!cell) return;

  const line = document.createElement("div");
  line.className = "current-time-line";
  line.style.top = `${minutes * 0.9}px`;

  const label = document.createElement("span");
  label.className = "current-time-label";
  label.textContent = now.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit"
  });

  line.appendChild(label);
  cell.appendChild(line);
}

setInterval(updateCurrentTimeLine, 1000);
$("#weekBody").addEventListener("click", event => {
  if (event.target.closest(".calendar-event")) return;

  const cell = event.target.closest("td[data-date]");

  if (!cell) return;

  const date = cell.dataset.date;
  const hour = Number(cell.dataset.hour);

  resetEventForm();

  $("#eventDate").value = date;
  $("#eventTime").value =
    String(hour).padStart(2, "0") + ":00";

  $("#eventEndTime").value = hour === 23
    ? "23:59"
    : String(hour + 1).padStart(2, "0") + ":00";

  $("#eventForm").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });

  $("#eventTitle").focus({ preventScroll: true });
});
function resetEventForm(){editingEventId=null;$("#eventForm").reset();$("#eventDate").value=localISODate(new Date());$("#eventTime").value="09:00";$("#eventEndTime").value="10:00";$("#eventFormHeading").textContent="Ajouter un événement";$("#eventSubmit").textContent="＋ Ajouter";$("#eventCancel").hidden=true}
function editEvent(eventId) {
  const e = data.events.find(x => x.id === eventId);

  if (!e) return;

  editingEventId = eventId;

  $("#eventTitle").value = e.title;
  $("#eventDate").value = e.date;
  $("#eventTime").value = e.time || "09:00";
  $("#eventEndTime").value = e.endTime || e.time || "10:00";
  $("#eventColor").value = e.color || "#469bff";
  $("#eventReminder").value = e.reminder ?? "none";

  $("#eventFormHeading").textContent = "Modifier l'événement";
  $("#eventSubmit").textContent = "Enregistrer";
  $("#eventCancel").hidden = false;

  $("#eventForm").scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}
function renderEvents(){const sorted=[...data.events].sort((a,b)=>(a.date+(a.time||"")).localeCompare(b.date+(b.time||"")));$("#eventCount").textContent=`${sorted.length} événement${sorted.length>1?"s":""}`;$("#eventList").classList.toggle("empty-state",!sorted.length);$("#eventList").innerHTML=sorted.length?sorted.map(e=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(e.title)}</b><small>${dateLabel(e.date)} · ${escapeHTML(e.time||"Horaire non défini")}${e.endTime?" – "+escapeHTML(e.endTime):""}</small></div><button class="text-btn" data-edit-event="${e.id}">Modifier</button><button class="delete-btn" data-del-event="${e.id}" aria-label="Supprimer">×</button></div>`).join(""):"Aucun événement ajouté.";$$('[data-del-event]').forEach(b=>b.onclick=()=>{data.events=data.events.filter(e=>e.id!==b.dataset.delEvent);if(editingEventId===b.dataset.delEvent)resetEventForm();save()});$$('[data-edit-event]').forEach(b=>b.onclick=()=>editEvent(b.dataset.editEvent));renderWeek();const today=localISODate(new Date()),todayEvents=sorted.filter(e=>e.date===today);$("#dashEvents").classList.toggle("empty-state",!todayEvents.length);$("#dashEvents").innerHTML=todayEvents.length?todayEvents.map(e=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(e.title)}</b><small>${escapeHTML(e.time||"Horaire non défini")}${e.endTime?" – "+escapeHTML(e.endTime):""}</small></div></div>`).join(""):"Aucun événement prévu aujourd'hui."}

function renderUpcomingEvents(){
  const container = $("#dashUpcomingEvents");
  const today = localISODate(new Date());

  const upcoming = [...data.events]
    .filter(event => event.date >= today)
    .sort((a, b) =>
      (a.date + (a.time || "")).localeCompare(b.date + (b.time || ""))
    )
    .slice(0, 5);

  container.classList.toggle("empty-state", !upcoming.length);

  container.innerHTML = upcoming.length
    ? upcoming.map(event => `
      <div class="data-row">
        <div class="data-row-main">
          <b>${escapeHTML(event.title)}</b>
          <small>
            ${dateLabel(event.date)} ·
            ${escapeHTML(event.time || "Horaire non défini")}
            ${event.endTime ? " – " + escapeHTML(event.endTime) : ""}
          </small>
        </div>
      </div>
    `).join("")
    : "Aucun événement à venir.";
}
function duration(ms){const s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;return [h,m,sec].map(n=>String(n).padStart(2,"0")).join(":")}
function renderTimer(){const elapsed=data.timer?Date.now()-data.timer.started:0;$("#timerDisplay").textContent=duration(elapsed);$("#timerStart").disabled=!!data.timer;$("#timerStop").disabled=!data.timer;$("#timerStatus").textContent=data.timer?`En cours : ${data.timer.label||"Activité sans nom"}`:"Le compteur est prêt."}
function renderSessions(){const total=data.sessions.reduce((a,s)=>a+s.seconds,0);$("#timeTotal").textContent=`Total : ${Math.round(total/60)} min`;$("#timeList").classList.toggle("empty-state",!data.sessions.length);$("#timeList").innerHTML=data.sessions.length?[...data.sessions].reverse().map(s=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(s.label||"Activité sans nom")}</b><small>${new Date(s.date).toLocaleString("fr-FR")}</small></div><span class="amount">${duration(s.seconds*1000)}</span><button class="delete-btn" data-del-session="${s.id}">×</button></div>`).join(""):"Aucune session enregistrée.";$$("[data-del-session]").forEach(b=>b.onclick=()=>{data.sessions=data.sessions.filter(s=>s.id!==b.dataset.delSession);save()});$("#dashTime").textContent=`${Math.floor(total/3600)}h ${String(Math.floor(total%3600/60)).padStart(2,"0")}`}
function renderFinance(){const inc=data.transactions.filter(t=>t.type==="income").reduce((a,t)=>a+t.amount,0),exp=data.transactions.filter(t=>t.type==="expense").reduce((a,t)=>a+t.amount,0),bal=inc-exp;$("#incomeTotal").textContent=money(inc);$("#expenseTotal").textContent=money(exp);$("#balanceTotal").textContent=money(bal);$("#dashBalance").textContent=money(bal);$("#dashBalance").className=bal<0?"negative":"";$("#financeList").classList.toggle("empty-state",!data.transactions.length);$("#financeList").innerHTML=data.transactions.length?[...data.transactions].reverse().map(t=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(t.title)}</b><small>${new Date(t.date).toLocaleDateString("fr-FR")} · ${t.type==="income"?"Revenu":"Dépense"}</small></div><span class="amount ${t.type==="income"?"positive":"negative"}">${t.type==="income"?"+":"−"} ${money(t.amount)}</span><button class="delete-btn" data-del-transaction="${t.id}">×</button></div>`).join(""):"Aucune opération enregistrée.";$$("[data-del-transaction]").forEach(b=>b.onclick=()=>{data.transactions=data.transactions.filter(t=>t.id!==b.dataset.delTransaction);save()})}
function renderGoals(){$("#dashGoals").textContent=data.goals.length;$("#goalList").classList.toggle("empty-state",!data.goals.length);$("#goalList").innerHTML=data.goals.length?data.goals.map(g=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(g.title)}</b><small>Objectif personnel</small></div><button class="delete-btn" data-del-goal="${g.id}">×</button></div>`).join(""):"Aucun objectif pour le moment.";$$("[data-del-goal]").forEach(b=>b.onclick=()=>{data.goals=data.goals.filter(g=>g.id!==b.dataset.delGoal);save()})}
function renderNotes(){$("#noteList").classList.toggle("empty-state",!data.notes.length);$("#noteList").innerHTML=data.notes.length?[...data.notes].reverse().map(n=>`<div class="note-card"><div class="panel-heading"><b>${escapeHTML(n.title)}</b><button class="delete-btn" data-del-note="${n.id}">×</button></div><p>${escapeHTML(n.content)}</p><small class="muted">${new Date(n.date).toLocaleDateString("fr-FR")}</small></div>`).join(""):"Aucune note enregistrée.";$$("[data-del-note]").forEach(b=>b.onclick=()=>{data.notes=data.notes.filter(n=>n.id!==b.dataset.delNote);save()})}
function renderStats(){const seconds=data.sessions.reduce((a,s)=>a+s.seconds,0);$("#statSessions").textContent=data.sessions.length;$("#statHours").textContent=(seconds/3600).toFixed(1).replace(".",",")+" h";$("#statDone").textContent=data.tasks.filter(t=>t.done).length;$("#statNotes").textContent=data.notes.length}
function renderAll() {
  renderNotifications();
  renderProfileAvatar();
  renderTasks();
  renderEvents();
  renderUpcomingEvents();
  renderTimer();
  renderSessions();
  renderFinance();
  renderGoals();
  renderNotes();
  renderStats();

  $("#greetingName").textContent = data.name
    ? ", " + data.name + " !"
    : " !";

  $("#settingsName").value = data.name || "";
$("#settingsLastName").value = data.lastName || "";
}
$("#taskForm").addEventListener("submit",e=>{e.preventDefault();data.tasks.push({id:id(),title:$("#taskTitle").value.trim(),priority:$("#taskPriority").value,done:false});$("#taskTitle").value="";save();toast("Tâche ajoutée.")});
$("#eventForm").addEventListener("submit", e => {
  e.preventDefault();

  if (!currentUser || syncBlocked) return;

  const title = $("#eventTitle").value.trim();
  const date = $("#eventDate").value;
  const time = $("#eventTime").value;
  const endTime = $("#eventEndTime").value;
  const color = $("#eventColor").value;
  const reminder = $("#eventReminder").value;

  if (endTime <= time) {
    toast("L'heure de fin doit être après l'heure de début.");
    return;
  }

  if (editingEventId) {
    const event = data.events.find(x => x.id === editingEventId);

    if (event) {
      Object.assign(event, {
        title,
        date,
        time,
        endTime,
        color,
        reminder
      });
    }

    toast("Événement modifié.");
  } else {
    data.events.push({
      id: id(),
      title,
      date,
      time,
      endTime,
      color,
      reminder
    });

    toast("Événement ajouté.");
  }

  resetEventForm();
  save();
});
$("#eventCancel").addEventListener("click",resetEventForm);
$("#weekPrev").addEventListener("click",()=>{weekOffset--;renderWeek()});
$("#weekNext").addEventListener("click",()=>{weekOffset++;renderWeek()});
$("#weekToday").addEventListener("click", () => {
  weekOffset = 0;
  mobileSelectedDay = (new Date().getDay() + 6) % 7;
  renderWeek();
  updateCurrentTimeLine();
});
$("#timerStart").addEventListener("click", () => {
  if (!currentUser || data.timer) return;

  data.timer = {
    started: Date.now(),
    label: $("#timerLabel").value.trim()
  };

  clearInterval(timerInterval);
  timerInterval = setInterval(renderTimer, 1000);

  save();
});
$("#timerStop").addEventListener("click",()=>{if(!data.timer)return;const seconds=Math.max(1,Math.round((Date.now()-data.timer.started)/1000));data.sessions.push({id:id(),label:data.timer.label,seconds,date:new Date().toISOString()});data.timer=null;clearInterval(timerInterval);save();toast("Session enregistrée.")});
$("#financeForm").addEventListener("submit",e=>{e.preventDefault();data.transactions.push({id:id(),title:$("#financeTitle").value.trim(),amount:Number($("#financeAmount").value),type:$("#financeType").value,date:new Date().toISOString()});$("#financeTitle").value="";$("#financeAmount").value="";save();toast("Opération ajoutée.")});
$("#goalForm").addEventListener("submit",e=>{e.preventDefault();data.goals.push({id:id(),title:$("#goalTitle").value.trim()});$("#goalTitle").value="";save();toast("Objectif créé.")});
$("#noteForm").addEventListener("submit",e=>{e.preventDefault();data.notes.push({id:id(),title:$("#noteTitle").value.trim(),content:$("#noteContent").value.trim(),date:new Date().toISOString()});$("#noteTitle").value="";$("#noteContent").value="";save();toast("Note enregistrée.")});
$("#saveSettings").addEventListener("click", () => {
  if (!currentUser || syncBlocked) return;

  data.name = $("#settingsName").value.trim();
  data.lastName = $("#settingsLastName").value.trim();

  save();
});
$("#exportData").addEventListener("click",()=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="pulse-sauvegarde.json";a.click();URL.revokeObjectURL(url);toast("Export préparé.")});
$("#clearData").addEventListener("click", () => {
  if (!currentUser) return;

  if (!confirm(
    "Effacer définitivement toutes les données de ton compte PULSE sur tous tes appareils ? Cette action est irréversible."
  )) return;

  clearInterval(timerInterval);
  timerInterval = null;

  data = structuredClone(defaultData);

  resetEventForm();

  save();
});
$("#todayLabel").textContent=new Date().toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long"});
$("#eventDate").value=localISODate(new Date());
$("#eventEndTime").value="10:00";
if(data.timer)timerInterval=setInterval(renderTimer,1000);
renderAll();
if("serviceWorker" in navigator && location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));

window.addEventListener("beforeunload", (event) => {
  if (syncBlocked || pendingSaves > 0) {
    event.preventDefault();
    event.returnValue = "";
  }
});

// PULSE V1.1 - Adaptation automatique du planning
mobileMedia.addEventListener("change", () => {
  renderWeek();
  updateCurrentTimeLine();
});

// PULSE - Détection des mises à jour

const PULSE_VERSION = "1.2.0";

let availableVersion = null;
let ignoredVersion = null;

async function checkForUpdate() {
  try {
    const response = await fetch(
      "./version.json",
      { cache: "no-store" }
    );

    if (!response.ok) return;

    const result = await response.json();

    if (
      result.version &&
      result.version !== PULSE_VERSION &&
      result.version !== ignoredVersion
    ) {
      availableVersion = result.version;

      $("#updateVersion").textContent =
        "Version " + availableVersion;

      $("#updateModal").hidden = false;
    }

  } catch (error) {
    console.log("Vérification des mises à jour impossible.");
  }
}

$("#updateLater").addEventListener("click", () => {
  ignoredVersion = availableVersion;
  $("#updateModal").hidden = true;
});

setTimeout(checkForUpdate, 3000);

setInterval(checkForUpdate, 60000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    checkForUpdate();
  }
});

// PULSE - Installation de la mise à jour

$("#updateNow").addEventListener("click", async () => {
    if (!confirm(
    "As-tu enregistré toutes tes modifications ? Les formulaires non enregistrés seront perdus pendant la mise à jour."
  )) return;
  
  const button = $("#updateNow");
  const message = $("#updateMessage");

  button.disabled = true;
  $("#updateLater").disabled = true;
  $("#appShell").inert = true;

  message.textContent = "Vérification des sauvegardes...";

  try {
    await saveQueue;

    if (syncBlocked) {
      throw new Error(
        "Sauvegarde bloquée. Exporte tes données avant de continuer."
      );
    }

    message.textContent = "Mise à jour en cours...";

    if ("serviceWorker" in navigator) {
      const registration =
        await navigator.serviceWorker.getRegistration();

      if (registration) {
        await registration.update();
      }
    }

    const url = new URL(window.location.href);

    url.searchParams.set("v", availableVersion);
    url.searchParams.set("refresh", Date.now());

    window.location.replace(url.href);

  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
    $("#updateLater").disabled = false;
    $("#appShell").inert = false;
  }
});

// PULSE - Affichage de la version actuelle

const versionLabel = document.createElement("p");

versionLabel.textContent = "PULSE • Version " + PULSE_VERSION;
versionLabel.style.textAlign = "center";
versionLabel.style.color = "#94a3b8";
versionLabel.style.fontSize = "13px";
versionLabel.style.marginTop = "25px";

document.getElementById("page-settings").appendChild(versionLabel);

// PULSE - Importation de la photo de profil

const profileAvatar = document.getElementById("profileAvatar");
const avatarInput = document.getElementById("avatarInput");
const avatarImage = document.getElementById("avatarImage");
const avatarInitial = document.getElementById("avatarInitial");

profileAvatar.addEventListener("click", () => {
  avatarInput.click();
});

// PULSE V1.2 - Recadrage manuel de la photo

const cropModal = $("#cropModal");
const cropCanvas = $("#cropCanvas");
const cropCtx = cropCanvas.getContext("2d");
const cropZoom = $("#cropZoom");

let cropImage = null;
let cropUserId = null;
let cropRequest = 0;
let cropScale = 1;
let cropX = 0;
let cropY = 0;
let cropDragging = false;
let cropPointerId = null;
let cropLastX = 0;
let cropLastY = 0;
let cropPreviousFocus = null;

function drawCrop() {
  if (!cropImage) return;

  const width = cropImage.naturalWidth * cropScale;
  const height = cropImage.naturalHeight * cropScale;

  cropX = Math.min(0, Math.max(300 - width, cropX));
  cropY = Math.min(0, Math.max(300 - height, cropY));

  cropCtx.fillStyle = "#101c2c";
  cropCtx.fillRect(0, 0, 300, 300);

  cropCtx.drawImage(
    cropImage,
    cropX,
    cropY,
    width,
    height
  );
}

function resetCrop() {
  if (!cropImage) return;

  cropZoom.value = "1";

  cropScale = Math.max(
    300 / cropImage.naturalWidth,
    300 / cropImage.naturalHeight
  );

  cropX = (300 - cropImage.naturalWidth * cropScale) / 2;
  cropY = (300 - cropImage.naturalHeight * cropScale) / 2;

  drawCrop();
}

function closeCrop() {
  cropModal.hidden = true;
  cropImage = null;
  cropUserId = null;
  cropDragging = false;
  cropPointerId = null;
  cropRequest++;

  cropCtx.clearRect(0, 0, 300, 300);

  $("#appShell").inert = false;

  cropPreviousFocus?.focus();
  cropPreviousFocus = null;
}

avatarInput.addEventListener("change", () => {
  const file = avatarInput.files[0];
  avatarInput.value = "";

  if (!file || !currentUser || syncBlocked) return;

  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    alert("Choisis une image JPG, PNG ou WEBP.");
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    alert("La photo ne doit pas dépasser 10 Mo.");
    return;
  }

  const userId = currentUser.id;
  const request = ++cropRequest;

  const image = new Image();
  const imageURL = URL.createObjectURL(file);

  image.onload = () => {
    URL.revokeObjectURL(imageURL);

    if (
      request !== cropRequest ||
      currentUser?.id !== userId ||
      syncBlocked ||
      $("#appShell").inert
    ) return;

    cropImage = image;
    cropUserId = userId;
    cropPreviousFocus = document.activeElement;

    resetCrop();

    cropModal.hidden = false;
    $("#appShell").inert = true;
    cropZoom.focus();
  };

  image.onerror = () => {
    URL.revokeObjectURL(imageURL);
    alert("Impossible de lire cette photo.");
  };

  image.src = imageURL;
});

// Zoom de la photo

cropZoom.addEventListener("input", () => {
  if (!cropImage) return;

  const oldScale = cropScale;

  const baseScale = Math.max(
    300 / cropImage.naturalWidth,
    300 / cropImage.naturalHeight
  );

  cropScale = baseScale * Number(cropZoom.value);

  const ratio = cropScale / oldScale;

  cropX = 150 - (150 - cropX) * ratio;
  cropY = 150 - (150 - cropY) * ratio;

  drawCrop();
});

// Déplacement avec la souris ou le doigt

cropCanvas.addEventListener("pointerdown", event => {
  if (!cropImage || cropDragging) return;

  cropDragging = true;
  cropPointerId = event.pointerId;
  cropLastX = event.clientX;
  cropLastY = event.clientY;

  cropCanvas.setPointerCapture(event.pointerId);
});

cropCanvas.addEventListener("pointermove", event => {
  if (!cropDragging || event.pointerId !== cropPointerId) return;

  const rect = cropCanvas.getBoundingClientRect();

  cropX += (event.clientX - cropLastX) * 300 / rect.width;
  cropY += (event.clientY - cropLastY) * 300 / rect.height;

  cropLastX = event.clientX;
  cropLastY = event.clientY;

  drawCrop();
});

function stopCropDragging(event) {
  if (event.pointerId !== cropPointerId) return;

  cropDragging = false;
  cropPointerId = null;
}

cropCanvas.addEventListener("pointerup", stopCropDragging);
cropCanvas.addEventListener("pointercancel", stopCropDragging);
cropCanvas.addEventListener("lostpointercapture", stopCropDragging);

// Réinitialisation et annulation

$("#cropReset").addEventListener("click", resetCrop);

$("#cropCancel").addEventListener("click", closeCrop);

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !cropModal.hidden) {
    closeCrop();
  }
});

// Validation et sauvegarde

$("#cropConfirm").addEventListener("click", () => {
  if (!cropImage) return;

  if (
    !currentUser ||
    currentUser.id !== cropUserId ||
    syncBlocked
  ) {
    closeCrop();
    alert("Impossible de sauvegarder la photo actuellement.");
    return;
  }

  const finalCanvas = document.createElement("canvas");

  finalCanvas.width = 256;
  finalCanvas.height = 256;

  const finalCtx = finalCanvas.getContext("2d");

  finalCtx.drawImage(cropCanvas, 0, 0, 256, 256);

  data.profilePhoto = finalCanvas.toDataURL(
    "image/jpeg",
    0.85
  );

  closeCrop();
  save();
});

// PULSE - Affichage de la photo sauvegardée

function renderProfileAvatar() {
  const fullName = [data.name, data.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();

  const letter = (fullName || currentUser?.email || "?")
    .charAt(0)
    .toUpperCase();

  const hasPhoto =
    typeof data.profilePhoto === "string" &&
    data.profilePhoto.startsWith("data:image/jpeg;base64,");

  const avatars = [
    ["avatarImage", "avatarInitial"],
    ["profileLargeImage", "profileLargeInitial"]
  ];

  avatars.forEach(([imageId, initialId]) => {
    const photo = document.getElementById(imageId);
    const initial = document.getElementById(initialId);

    initial.textContent = letter;

    if (hasPhoto) {
      photo.src = data.profilePhoto;
      photo.hidden = false;
      initial.hidden = true;
    } else {
      photo.removeAttribute("src");
      photo.hidden = true;
      initial.hidden = false;
    }
  });

  $("#profileFullName").textContent = fullName || "Mon profil";
  $("#settingsEmail").value = currentUser?.email || "";
}

// PULSE - Suppression de la photo de profil

document.getElementById("removeProfilePhoto")
  .addEventListener("click", () => {

    if (!currentUser || syncBlocked) return;

    if (!data.profilePhoto) {
      alert("Tu n'as pas de photo de profil.");
      return;
    }

    if (!confirm("Veux-tu supprimer ta photo de profil ?")) {
      return;
    }

    data.profilePhoto = null;

    save();
  });

  // PULSE V1.2 - Bouton Plus du menu mobile

$("#mobileMore").addEventListener("click", () => {
  $("#sidebar").classList.toggle("open");
});

// PULSE V1.2 - Modification de la photo depuis le profil

$("#changeProfilePhoto").addEventListener("click", () => {
  $("#avatarInput").click();
});

// PULSE V1.2 - Centre de notifications

const notificationBtn = $("#notificationBtn");
const notificationPanel = $("#notificationPanel");

function openNotifications() {
  if (!currentUser) return;

  notificationPanel.hidden = false;
  notificationBtn.setAttribute("aria-expanded", "true");
}

function closeNotifications() {
  notificationPanel.hidden = true;
  notificationBtn.setAttribute("aria-expanded", "false");
}

// Ouverture et fermeture avec la cloche

notificationBtn.addEventListener("click", () => {
  if (notificationPanel.hidden) {
    openNotifications();
  } else {
    closeNotifications();
  }
});

// Fermeture avec la croix

$("#closeNotifications").addEventListener("click", () => {
  closeNotifications();
});

// Fermeture en cliquant en dehors du panneau

document.addEventListener("click", event => {
  if (
    !notificationPanel.hidden &&
    !notificationPanel.contains(event.target) &&
    !notificationBtn.contains(event.target)
  ) {
    closeNotifications();
  }
});

// Fermeture avec la touche Échap

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeNotifications();
  }
});

// PULSE V1.2 - Gestion des notifications

function renderNotifications() {
  const notifications = data.notifications || [];
  const badge = $("#notificationBadge");
  const list = $("#notificationList");

  const unread = notifications.filter(n => !n.read).length;

  badge.textContent = unread > 99 ? "99+" : unread;
  badge.hidden = unread === 0;

  if (notifications.length === 0) {
    list.innerHTML = `
      <div class="notification-empty">
        <i data-lucide="bell-off"></i>
        <p>Aucune notification</p>
        <small>Tu es à jour !</small>
      </div>
    `;
  } else {
    list.innerHTML = [...notifications].reverse().map(n => `
      <div class="notification-item ${n.read ? "" : "unread"}">

        <div class="notification-icon">
          <i data-lucide="${
            n.type === "event" ? "calendar-clock" :
            n.type === "task" ? "list-checks" : "bell"
          }"></i>
        </div>

        <div class="notification-content">
          <b>${escapeHTML(n.title)}</b>
          <p>${escapeHTML(n.message)}</p>
          <small>
            ${new Date(n.date).toLocaleString("fr-FR")}
          </small>
        </div>

        ${n.read ? "" : '<span class="notification-unread-dot"></span>'}

      </div>
    `).join("");
  }

  $("#markAllNotifications").disabled = unread === 0;
  $("#clearNotifications").disabled = notifications.length === 0;

  if (window.lucide) {
    lucide.createIcons();
  }
}

function addNotification(title, message, type = "info") {
  if (!currentUser || syncBlocked) return;

  data.notifications.push({
    id: id(),
    title,
    message,
    type,
    date: new Date().toISOString(),
    read: false
  });

  save();
}

// Marquer toutes les notifications comme lues

$("#markAllNotifications").addEventListener("click", () => {
  if (!currentUser || syncBlocked) return;

  data.notifications.forEach(n => {
    n.read = true;
  });

  save();
});

// Effacer les notifications

$("#clearNotifications").addEventListener("click", () => {
  if (!currentUser || syncBlocked) return;
  if (!data.notifications.length) return;

  if (!confirm("Effacer toutes tes notifications ?")) return;

  data.notifications = [];

  save();
});

// PULSE V1.2 - Rappels automatiques du planning

function checkEventReminders() {
  if (!currentUser || syncBlocked) return;
  if (pendingSaves > 0 || $("#appShell").inert) return;

  const now = Date.now();
  let changed = false;

  data.events.forEach(event => {
    if (!["0", "5", "15", "30", "60", "1440"]
      .includes(event.reminder)) return;

    const eventTime = new Date(
      event.date + "T" + event.time + ":00"
    ).getTime();

    if (!Number.isFinite(eventTime)) return;

    const reminderTime =
      eventTime - Number(event.reminder) * 60000;

    const reminderKey =
      `${event.id}-${event.date}-${event.time}-${event.reminder}`;

    if (
      now >= reminderTime &&
      now <= eventTime + 60000 &&
      !data.reminderHistory.includes(reminderKey)
    ) {
      data.reminderHistory.push(reminderKey);

      data.notifications.push({
        id: id(),
        title: "Rappel du planning",
        message: `${event.title} — prévu à ${event.time}`,
        type: "event",
        date: new Date().toISOString(),
        read: false
      });

      changed = true;
    }
  });

  if (changed) {
    save(false);
    toast("Tu as un nouveau rappel !");
  }
}

// Vérification toutes les 5 secondes

setInterval(checkEventReminders, 5000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    checkEventReminders();
  }
});

// PULSE V1.2 - Notifications Push

const VAPID_PUBLIC_KEY = "BBVyPKzWwXRVYy2sLUnsuMuZSpiK8THMBysEKbuVAKWM5H_9ZRatUiTh6KlKBTmTLtFdEkBVSNRqxOvn5Ekg8Ho";

function vapidKeyToUint8Array(key) {
  const padding = "=".repeat((4 - key.length % 4) % 4);

  const base64 = (key + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const rawData = window.atob(base64);

  return Uint8Array.from(
    rawData,
    char => char.charCodeAt(0)
  );
}

// PULSE V1.2 - Autorisation des notifications

const pushEnableButton = document.getElementById("enablePush");
const pushStatusLabel = document.getElementById("pushStatus");
const pushMessageLabel = document.getElementById("pushMessage");

function refreshPushPermission() {
  if (
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    pushStatusLabel.textContent = "Non compatibles";
    pushEnableButton.disabled = true;
    return;
  }

  pushEnableButton.disabled = Notification.permission === "denied";

  if (Notification.permission === "granted") {
    pushStatusLabel.textContent = "Autorisation accordée";
  } else if (Notification.permission === "denied") {
    pushStatusLabel.textContent = "Autorisation refusée";
  } else {
    pushStatusLabel.textContent = "Désactivées";
  }
}

pushEnableButton.addEventListener("click", async () => {
  if (!currentUser) return;

  const userId = currentUser.id;

  pushEnableButton.disabled = true;
  pushMessageLabel.textContent = "Connexion de l'appareil...";

  try {
    const permission = await Notification.requestPermission();

    if (permission !== "granted") {
      throw new Error("Autorisation non accordée.");
    }

    const registration = await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: vapidKeyToUint8Array(VAPID_PUBLIC_KEY)
      });
    }

    const subscriptionData = subscription.toJSON();

    if (currentUser?.id !== userId) {
      throw new Error("Le compte a changé.");
    }

    const { error } = await supabaseClient
      .from("push_subscriptions")
      .upsert({
        user_id: userId,
        endpoint: subscriptionData.endpoint,
        p256dh: subscriptionData.keys.p256dh,
        auth: subscriptionData.keys.auth,
        device_name: navigator.userAgent
      }, {
        onConflict: "endpoint"
      });

    if (error) throw error;

    pushStatusLabel.textContent = "Appareil connecté";
    pushStatusLabel.classList.add("active");

    pushMessageLabel.textContent =
      "Cet appareil est enregistré avec succès.";

  } catch (error) {
    refreshPushPermission();
    pushMessageLabel.textContent = "Erreur : " + error.message;
  } finally {
    pushEnableButton.disabled =
      Notification.permission === "denied";
  }
});

refreshPushPermission();
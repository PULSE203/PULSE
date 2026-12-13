const STORE_KEY = "pulse_v1_data";

const defaultData = {
  name: "",
  lastName: "",
  profilePhoto: null,
  notifications: [],
  reminderHistory: [],
    tasks: [],
  events: [],
  schoolSchedule: [],
  sessions: [],
  transactions: [],
  budgets: [],
  budgetAlertHistory: [],
  savingsGoals: [],
  subscriptions: [],
  subscriptionHistory: [],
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
await syncEcoleDirecteEvents();

  if (data.timer) {
    timerInterval = setInterval(renderTimer, 1000);
  }

      renderAll();
  updateSyncStatus();

  checkSubscriptionPayments();

  return true;

}


// ========================================
// PULSE - Synchronisation ÉcoleDirecte
// ========================================

let schoolRequestRunning = false;

function updateSchoolConnection(connected) {

  const status = document.getElementById(
    "schoolConnectionStatus"
  );

  status.textContent = connected
    ? "ÉcoleDirecte connecté"
    : "ÉcoleDirecte non connecté";

  status.classList.toggle("connected", connected);

  document.getElementById(
    "schoolConnectForm"
  ).hidden = connected;

  document.getElementById(
    "schoolSyncBtn"
  ).hidden = !connected;

  document.getElementById(
    "schoolDisconnectBtn"
  ).hidden = !connected;

}

async function syncEcoleDirecteEvents() {

  if (!currentUser || syncBlocked ||
      schoolRequestRunning) return false;

  const userId = currentUser.id;

  const status = document.getElementById(
    "schoolSyncStatus"
  );

  schoolRequestRunning = true;

  try {

    const { data: connection, error: statusError } =
      await supabaseClient.functions.invoke(
        "ecoledirecte-sync",
        {
          body: { action: "status" }
        }
      );

    if (currentUser?.id !== userId ||
        syncBlocked) return false;

    if (statusError || !connection?.success) {
      throw new Error("Vérification impossible.");
    }

    updateSchoolConnection(connection.connected);

    if (!connection.connected) {

      data.schoolSchedule = [];

      status.textContent =
        "Connecte ton calendrier pour importer tes cours.";

      return false;
    }

    status.textContent =
      "Synchronisation en cours...";

    const { data: result, error } =
      await supabaseClient.functions.invoke(
        "ecoledirecte-sync",
        {
          body: { action: "sync" }
        }
      );

    if (currentUser?.id !== userId ||
        syncBlocked) return false;

    if (error || !result?.success ||
        !Array.isArray(result.events)) {
      throw new Error("Synchronisation impossible.");
    }

    data.schoolSchedule = result.events;

    const schoolIds = new Set(
      data.schoolSchedule.map(course => course.id)
    );

    data.events = data.events.filter(event =>
      !(
        String(event.id).startsWith("ecoledirecte-") &&
        schoolIds.has(event.id)
      )
    );

    status.textContent =
      `${result.events.length} cours synchronisés à ` +
      new Date().toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit"
      });

    return true;

  } catch {

    if (currentUser?.id === userId) {
      status.textContent =
        "Impossible de synchroniser ÉcoleDirecte.";
    }

    return false;

  } finally {

    schoolRequestRunning = false;

  }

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
    checkBudgetAlerts();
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
function renderTasks() {

  const list = $("#taskList");
  const dash = $("#dashTaskList");

  $("#taskCount").textContent =
    `${data.tasks.length} tâche${data.tasks.length > 1 ? "s" : ""}`;

  list.classList.toggle("empty-state", !data.tasks.length);

  list.innerHTML = data.tasks.length
    ? data.tasks.map(t => taskMarkup(t)).join("")
    : "Tu n'as pas encore de tâche.";

  const pending = data.tasks.filter(t => !t.done);

  dash.classList.toggle("empty-state", !pending.length);

  dash.innerHTML = pending.length
    ? pending.slice(0, 4).map(t => taskMarkup(t, true)).join("")
    : "Aucune tâche en attente.";

  $$("[data-task]").forEach(el => {
    el.addEventListener("change", () => {
      const t = data.tasks.find(x => x.id === el.dataset.task);

      if (t) {
        t.done = el.checked;
        save();
      }
    });
  });

  $$("[data-delete-task]").forEach(el => {
    el.addEventListener("click", () => {
      pulseDelete("tasks", el.dataset.deleteTask, "cette tâche");
    });
  });

  $("#dashTasks").innerHTML =
    `${data.tasks.filter(t => t.done).length} <i>/ ${data.tasks.length}</i>`;

}
function localISODate(date){const d=new Date(date);d.setMinutes(d.getMinutes()-d.getTimezoneOffset());return d.toISOString().slice(0,10)}
function mondayOf(date){const d=new Date(date);d.setHours(12,0,0,0);const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);return d}
function addDays(date,n){const d=new Date(date);d.setDate(d.getDate()+n);return d}
// PULSE - Couleurs des matières ÉcoleDirecte

function getSchoolColor(title) {

  const name = String(title || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (name.includes("math")) return "#3b82f6";
  if (name.includes("francais")) return "#a855f7";
  if (name.includes("anglais")) return "#22c55e";
  if (name.includes("espagnol")) return "#f97316";
  if (name.includes("economie")) return "#eab308";
  if (name.includes("droit")) return "#eab308";
  if (name.includes("profess")) return "#06b6d4";
  if (name.includes("histoire")) return "#ec4899";
  if (name.includes("geograph")) return "#ec4899";
  if (name.includes("physique")) return "#ef4444";
  if (name.includes("sport")) return "#ef4444";
  if (name.includes("arts")) return "#8b5cf6";
  if (name.includes("repas")) return "#64748b";
  if (name.includes("soutien")) return "#14b8a6";
  if (name.includes("prevention")) return "#84cc16";
  if (name.includes("reflexion")) return "#d946ef";
  if (name.includes("vie de")) return "#f59e0b";

  return "#94a3b8";

}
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

    
const events = [
  ...(data.schoolSchedule || []).map(e => ({
    ...e,
    isSchool: true
  })),
  ...(data.events || []).map(e => ({
    ...e,
    isSchool: false
  }))
]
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
    { length: 15 },
    (_, index) => {
      const h = index + 7;
      return `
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
                const color = e.isSchool
  ? getSchoolColor(e.title)
  : (/^#[0-9a-f]{6}$/i.test(e.color || "")
      ? e.color
      : "#469bff");
                

                
const tag = e.isSchool ? "div" : "button";

return `
  <${tag}
    class="calendar-event ${e.isSchool ? "school-calendar-event" : ""}"
    ${e.isSchool ? "" : `type="button" data-calendar-event="${escapeHTML(e.id)}"`}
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
  </${tag}>
`;

              }).join("")}
            </td>
          `;
                }).join("")}
      </tr>
    `;
    }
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
function renderEvents(){const sorted=[...data.events].sort((a,b)=>(a.date+(a.time||"")).localeCompare(b.date+(b.time||"")));$("#eventCount").textContent=`${sorted.length} événement${sorted.length>1?"s":""}`;$("#eventList").classList.toggle("empty-state",!sorted.length);$("#eventList").innerHTML=sorted.length?sorted.map(e=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(e.title)}</b><small>${dateLabel(e.date)} · ${escapeHTML(e.time||"Horaire non défini")}${e.endTime?" – "+escapeHTML(e.endTime):""}</small></div><button class="text-btn" data-edit-event="${e.id}">Modifier</button><button class="delete-btn" data-del-event="${e.id}" aria-label="Supprimer">×</button></div>`).join(""):"Aucun événement ajouté.";$$('[data-del-event]').forEach(b=>b.onclick=()=>pulseDelete("events",b.dataset.delEvent,"cet événement"));$$('[data-edit-event]').forEach(b=>b.onclick=()=>editEvent(b.dataset.editEvent));renderWeek();const today=localISODate(new Date()),todayEvents=sorted.filter(e=>e.date===today);$("#dashEvents").classList.toggle("empty-state",!todayEvents.length);$("#dashEvents").innerHTML=todayEvents.length?todayEvents.map(e=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(e.title)}</b><small>${escapeHTML(e.time||"Horaire non défini")}${e.endTime?" – "+escapeHTML(e.endTime):""}</small></div></div>`).join(""):"Aucun événement prévu aujourd'hui."}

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
function renderSessions(){const total=data.sessions.reduce((a,s)=>a+s.seconds,0);$("#timeTotal").textContent=`Total : ${Math.round(total/60)} min`;$("#timeList").classList.toggle("empty-state",!data.sessions.length);$("#timeList").innerHTML=data.sessions.length?[...data.sessions].reverse().map(s=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(s.label||"Activité sans nom")}</b><small>${new Date(s.date).toLocaleString("fr-FR")}</small></div><span class="amount">${duration(s.seconds*1000)}</span><button class="delete-btn" data-del-session="${s.id}">×</button></div>`).join(""):"Aucune session enregistrée.";$$("[data-del-session]").forEach(b=>b.onclick=()=>pulseDelete("sessions",b.dataset.delSession,"cette session"));$("#dashTime").textContent=`${Math.floor(total/3600)}h ${String(Math.floor(total%3600/60)).padStart(2,"0")}`}

// PULSE V1.3 - Gestion des finances

let financeMonthOffset = 0;

function getFinanceMonth() {
  const now = new Date();

  return new Date(
    now.getFullYear(),
    now.getMonth() + financeMonthOffset,
    1
  );
}

function getMonthlyTransactions() {
  const month = getFinanceMonth();

  return data.transactions.filter(t => {
    const date = new Date(t.date);

    return (
      date.getFullYear() === month.getFullYear() &&
      date.getMonth() === month.getMonth()
    );
  });
}

function renderFinance() {
  renderFinanceOverview();
    renderFinanceCharts();
      renderBudgets();
        renderSavings();
          renderSubscriptions();

  const inc = data.transactions
    .filter(t => t.type === "income")
    .reduce((a, t) => a + Math.round(t.amount * 100), 0) / 100;

  const exp = data.transactions
    .filter(t => t.type === "expense")
    .reduce((a, t) => a + Math.round(t.amount * 100), 0) / 100;

  const bal = inc - exp;

  $("#incomeTotal").textContent = money(inc);
  $("#expenseTotal").textContent = money(exp);
  $("#balanceTotal").textContent = money(bal);

  const now = new Date();

const monthlyBalance = data.transactions
  .filter(t => {
    const date = new Date(t.date);

    return date.getMonth() === now.getMonth() &&
           date.getFullYear() === now.getFullYear();
  })
  .reduce((total, t) => {
    const amount = Math.round(t.amount * 100);

    return total + (t.type === "income" ? amount : -amount);
  }, 0) / 100;

$("#dashBalance").textContent = money(monthlyBalance);
$("#dashBalance").className =
  monthlyBalance < 0 ? "negative" : "";

  $("#financeMonth").textContent =
    getFinanceMonth().toLocaleDateString("fr-FR", {
      month: "long",
      year: "numeric"
    });

  const search = $("#financeSearch").value
    .trim()
    .toLowerCase();

  const filter = $("#financeFilter").value;

  const transactions = getMonthlyTransactions()
    .filter(t => {
      const category = t.category || "Autres";

      const matchesSearch =
        t.title.toLowerCase().includes(search) ||
        category.toLowerCase().includes(search);

      const matchesType =
        filter === "all" || t.type === filter;

      return matchesSearch && matchesType;
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  const list = $("#financeList");

  list.classList.toggle(
    "empty-state",
    !transactions.length
  );

  list.innerHTML = transactions.length
    ? transactions.map(t => `
      <div class="data-row">

        <div class="data-row-main">
          <b>${escapeHTML(t.title)}</b>

          <small>
            ${new Date(t.date).toLocaleDateString("fr-FR")}
            · ${t.type === "income" ? "Revenu" : "Dépense"}
            · ${escapeHTML(t.category || "Autres")}
          </small>
        </div>

        <span class="amount ${
          t.type === "income" ? "positive" : "negative"
        }">
          ${t.type === "income" ? "+" : "−"}
          ${money(t.amount)}
        </span>

        <button
          class="delete-btn"
          data-del-transaction="${escapeHTML(t.id)}"
          aria-label="Supprimer">
          ×
        </button>

      </div>
    `).join("")
    : "Aucune opération pour cette période.";

  $$("[data-del-transaction]").forEach(button => {

  button.onclick = async () => {

    if (!currentUser || syncBlocked) return;

    const userId = currentUser.id;
    const transactionId = button.dataset.delTransaction;

    const transaction = data.transactions.find(
      t => t.id === transactionId
    );

    if (!transaction) return;

    const confirmed = await pulseConfirm({
      title: "Supprimer cette opération ?",
      message: transaction.title + " · " +
        money(transaction.amount) +
        ". Cette action est irréversible.",
      confirmText: "Supprimer l'opération",
      danger: true
    });

    if (!confirmed) return;

    if (!currentUser ||
        currentUser.id !== userId ||
        syncBlocked) return;

    data.transactions = data.transactions.filter(
      t => t.id !== transactionId
    );

    save();

    toast("Opération supprimée.");

  };

});
}

function renderGoals(){$("#dashGoals").textContent=data.goals.length;$("#goalList").classList.toggle("empty-state",!data.goals.length);$("#goalList").innerHTML=data.goals.length?data.goals.map(g=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(g.title)}</b><small>Objectif personnel</small></div><button class="delete-btn" data-del-goal="${g.id}">×</button></div>`).join(""):"Aucun objectif pour le moment.";$$("[data-del-goal]").forEach(b=>b.onclick=()=>pulseDelete("goals",b.dataset.delGoal,"cet objectif"))}
function renderNotes(){$("#noteList").classList.toggle("empty-state",!data.notes.length);$("#noteList").innerHTML=data.notes.length?[...data.notes].reverse().map(n=>`<div class="note-card"><div class="panel-heading"><b>${escapeHTML(n.title)}</b><button class="delete-btn" data-del-note="${n.id}">×</button></div><p>${escapeHTML(n.content)}</p><small class="muted">${new Date(n.date).toLocaleDateString("fr-FR")}</small></div>`).join(""):"Aucune note enregistrée.";$$("[data-del-note]").forEach(b=>b.onclick=()=>pulseDelete("notes",b.dataset.delNote,"cette note"))}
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

// PULSE V1.3 - Enregistrement des transactions

$("#financeForm").addEventListener("submit", e => {
  e.preventDefault();

  if (!currentUser || syncBlocked) return;

  const title = $("#financeTitle").value.trim();
  const amount = Number($("#financeAmount").value);
  const type = $("#financeType").value;
  const category = $("#financeCategory").value;

  if (
    !title ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !["income", "expense"].includes(type)
  ) {
    toast("Vérifie les informations de ton opération.");
    return;
  }

  data.transactions.push({
    id: id(),
    title,
    amount: Math.round(amount * 100) / 100,
    type,
    category,
    date: new Date().toISOString()
  });

  $("#financeTitle").value = "";
  $("#financeAmount").value = "";

  save();

  $("#financeCreateDialog").close();

toast("Opération ajoutée.");
});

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

const PULSE_VERSION = "1.5.0";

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
  .addEventListener("click", async () => {

    if (!currentUser || syncBlocked) return;

    if (!data.profilePhoto) {
      toast("Tu n'as pas de photo de profil.");
      return;
    }

    const userId = currentUser.id;

    const confirmed = await pulseConfirm({
      title: "Supprimer ta photo de profil ?",
      message: "Ton avatar sera remplacé par tes initiales.",
      confirmText: "Supprimer la photo",
      danger: true
    });

    if (!confirmed ||
        !currentUser ||
        currentUser.id !== userId ||
        syncBlocked) return;

    data.profilePhoto = null;

    save();

    toast("Photo de profil supprimée.");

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


// PULSE V1.3 - Navigation financière

$("#financePrev").addEventListener("click", () => {
  financeMonthOffset--;
  renderFinance();
});

$("#financeNext").addEventListener("click", () => {
  financeMonthOffset++;
  renderFinance();
});

$("#financeSearch").addEventListener("input", () => {
  renderFinance();
});

$("#financeFilter").addEventListener("change", () => {
  renderFinance();
});


// PULSE V1.3 - Graphiques financiers

let balanceChartInstance = null;
let expenseChartInstance = null;

function renderFinanceCharts() {

  if (typeof Chart === "undefined") return;

  if (!$("#page-finance").classList.contains("active")) return;

  const month = getFinanceMonth();
  const transactions = getMonthlyTransactions();

  const year = month.getFullYear();
  const monthIndex = month.getMonth();

  const daysInMonth = new Date(
    year, monthIndex + 1, 0
  ).getDate();

  const labels = [];
  const balances = [];

  // Calcul du solde avant le mois sélectionné

  let balance = data.transactions
    .filter(t => new Date(t.date) < month)
    .reduce((total, t) => {
      const amount = Math.round(t.amount * 100);

      return total + (
        t.type === "income" ? amount : -amount
      );
    }, 0);

  // Évolution quotidienne du solde

  for (let day = 1; day <= daysInMonth; day++) {

    const dailyTransactions = transactions.filter(
      t => new Date(t.date).getDate() === day
    );

    dailyTransactions.forEach(t => {
      const amount = Math.round(t.amount * 100);

      balance += t.type === "income"
        ? amount
        : -amount;
    });

    labels.push(String(day));
    balances.push(balance / 100);
  }

  if (balanceChartInstance) {
    balanceChartInstance.destroy();
  }

  balanceChartInstance = new Chart($("#balanceChart"), {
    type: "line",

    data: {
      labels,

      datasets: [{
        label: "Solde",
        data: balances,
        borderColor: "#469bff",
        backgroundColor: "rgba(70, 155, 255, 0.15)",
        borderWidth: 3,
        fill: true,
        tension: 0.35,
        pointRadius: 0,
        pointHoverRadius: 5
      }]
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,

      interaction: {
        mode: "index",
        intersect: false
      },

      plugins: {
        legend: {
          display: false
        },

        tooltip: {
          callbacks: {
            label: context => money(context.parsed.y)
          }
        }
      },

      scales: {
        x: {
          ticks: {
            color: "#94a3b8",
            maxTicksLimit: 8
          },
          grid: {
            display: false
          }
        },

        y: {
          ticks: {
            color: "#94a3b8",
            callback: value => money(value)
          },
          grid: {
            color: "rgba(148, 163, 184, 0.1)"
          }
        }
      }
    }
  });

  // Répartition des dépenses par catégorie

  const categories = new Map();

  transactions
    .filter(t => t.type === "expense")
    .forEach(t => {
      const category = t.category || "Autres";

      categories.set(
        category,
        (categories.get(category) || 0) +
        Math.round(t.amount * 100)
      );
    });

  const hasExpenses = categories.size > 0;

  if (expenseChartInstance) {
    expenseChartInstance.destroy();
  }

  expenseChartInstance = new Chart($("#expenseChart"), {
    type: "doughnut",

    data: {
      labels: hasExpenses
        ? [...categories.keys()]
        : ["Aucune dépense"],

      datasets: [{
        data: hasExpenses
          ? [...categories.values()].map(v => v / 100)
          : [1],

        backgroundColor: hasExpenses
          ? [
              "#469bff",
              "#a78bfa",
              "#f59e0b",
              "#2dd4bf",
              "#f472b6",
              "#4ade80",
              "#fb7185",
              "#818cf8",
              "#38bdf8",
              "#facc15"
            ]
          : ["#243247"],

        borderWidth: 0,
        hoverOffset: 6
      }]
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "72%",

      plugins: {
        legend: {
          position: "bottom",

          labels: {
            color: "#cbd5e1",
            padding: 15,
            usePointStyle: true
          }
        },

        tooltip: {
          enabled: hasExpenses,

          callbacks: {
            label: context =>
              context.label + " : " + money(context.parsed)
          }
        }
      }
    }
  });
}


// PULSE V1.3 - Budgets mensuels

function renderBudgets() {

  const list = $("#budgetList");
  const transactions = getMonthlyTransactions();

  list.innerHTML = data.budgets.length
    ? data.budgets.map(budget => {

      const spent = transactions
        .filter(t =>
          t.type === "expense" &&
          (t.category || "Autres") === budget.category
        )
        .reduce((total, t) =>
          total + Math.round(t.amount * 100), 0
        ) / 100;

      const remaining =
        Math.round((budget.amount - spent) * 100) / 100;

      const percent = spent / budget.amount * 100;

      const status = percent >= 100
        ? "danger"
        : percent >= 80
          ? "warning"
          : "normal";

      return `
        <div class="budget-card ${status}">

          <div class="budget-card-header">

            <div>
              <h3>${escapeHTML(budget.category)}</h3>
              <small>Budget mensuel</small>
            </div>

            <button
              class="delete-btn"
              data-delete-budget="${escapeHTML(budget.id)}"
              aria-label="Supprimer le budget">
              ×
            </button>

          </div>

          <div class="budget-amounts">
            <strong>${money(spent)}</strong>
            <span>sur ${money(budget.amount)}</span>
          </div>

          <div class="budget-progress">
            <div
              class="budget-progress-fill"
              style="width: ${Math.max(0, Math.min(100, percent))}%">
            </div>
          </div>

          <div class="budget-footer">

            <span>
              ${remaining < 0
                ? "Dépassé de " + money(-remaining)
                : money(remaining) + " restants"}
            </span>

            <strong>${Math.round(percent)} %</strong>

          </div>

        </div>
      `;

    }).join("")
    : '<p class="muted">Aucun budget configuré.</p>';

  $$("[data-delete-budget]").forEach(button => {
    button.onclick = async () => {

      if (!currentUser || syncBlocked) return;

      const userId = currentUser.id;

const confirmed = await pulseConfirm({
  title: "Supprimer ce budget ?",
  message: "Le budget sera supprimé, mais tes transactions seront conservées.",
  confirmText: "Supprimer le budget",
  danger: true
});

if (!confirmed ||
    !currentUser ||
    currentUser.id !== userId ||
    syncBlocked) return;

      data.budgets = data.budgets.filter(
        b => b.id !== button.dataset.deleteBudget
      );

      save();
    };
  });
}

// Création et modification des budgets

$("#budgetForm").addEventListener("submit", e => {

  e.preventDefault();

  if (!currentUser || syncBlocked) return;

  const category = $("#budgetCategory").value;
  const amount = Math.round(
    Number($("#budgetAmount").value) * 100
  ) / 100;

  if (!Number.isFinite(amount) || amount <= 0) {
    toast("Entre un montant valide.");
    return;
  }

  const existing = data.budgets.find(
    b => b.category === category
  );

  if (existing) {

    if (!confirm(
      "Un budget existe déjà pour cette catégorie. Le modifier ?"
    )) return;

    existing.amount = amount;

  } else {

    data.budgets.push({
      id: id(),
      category,
      amount
    });

  }

  $("#budgetAmount").value = "";

  save();

  $("#budgetCreateDialog").close();

toast("Budget enregistré.");
});

// Activation du bouton de création

$("#budgetForm button[type='submit']").disabled = false;


// PULSE V1.3 - Alertes automatiques des budgets

function checkBudgetAlerts() {

  if (!currentUser || syncBlocked) return;

  const now = new Date();

  const monthKey = localISODate(now).slice(0, 7);

  const transactions = data.transactions.filter(t => {
    const date = new Date(t.date);

    return (
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      t.type === "expense"
    );
  });

  data.budgets.forEach(budget => {

    const spent = transactions
      .filter(t =>
        (t.category || "Autres") === budget.category
      )
      .reduce((total, t) =>
        total + Math.round(t.amount * 100), 0
      );

    const limit = Math.round(budget.amount * 100);

    if (limit <= 0) return;

    const percent = spent / limit * 100;

    const warningKey =
      `${monthKey}-${budget.category}-80`;

    const dangerKey =
      `${monthKey}-${budget.category}-100`;

    let title = "";
    let message = "";

    // Budget atteint ou dépassé

    if (percent >= 100) {

      if (data.budgetAlertHistory.includes(dangerKey)) return;

      data.budgetAlertHistory.push(dangerKey);

      if (!data.budgetAlertHistory.includes(warningKey)) {
        data.budgetAlertHistory.push(warningKey);
      }

      title = spent > limit
        ? "Budget dépassé"
        : "Budget atteint";

      message = spent > limit
        ? `Tu as dépassé ton budget ${budget.category} de ${money((spent - limit) / 100)}.`
        : `Tu as utilisé 100 % de ton budget ${budget.category}.`;

    // Budget presque atteint

    } else if (percent >= 80) {

      if (data.budgetAlertHistory.includes(warningKey)) return;

      data.budgetAlertHistory.push(warningKey);

      title = "Attention à ton budget";

      message =
        `Tu as utilisé ${Math.floor(percent)} % de ton budget ${budget.category}. Il te reste ${money((limit - spent) / 100)}.`;

    }

    if (title) {

      data.notifications.push({
        id: id(),
        title,
        message,
        type: "budget",
        date: new Date().toISOString(),
        read: false
      });

    }

  });
}



// PULSE V1.3 - Gestion des objectifs d'épargne

function renderSavings() {

  const goals = data.savingsGoals;

  const total = goals.reduce(
    (sum, goal) => sum + goal.saved, 0
  );

  const active = goals.filter(
    goal => goal.saved < goal.target
  ).length;

  $("#savingsTotal").textContent = money(total / 100);

  $("#savingsCount").textContent =
    active + (active > 1
      ? " objectifs en cours"
      : " objectif en cours");

  $("#savingsList").innerHTML = goals.length
    ? goals.map(goal => {

      const percent = goal.saved / goal.target * 100;
      const completed = goal.saved >= goal.target;

      return `
        <div class="savings-card ${completed ? "completed" : ""}">

          <div class="savings-card-header">

            <div>
              <h3>${escapeHTML(goal.title)}</h3>
              <small>
                Objectif : ${money(goal.target / 100)}
              </small>
            </div>

            <button
              type="button"
              class="delete-btn"
              data-savings-action="delete"
              data-savings-id="${escapeHTML(goal.id)}"
              aria-label="Supprimer l'objectif">
              ×
            </button>

          </div>

          <div class="savings-amounts">
            <strong>${money(goal.saved / 100)}</strong>
            <span>${Math.floor(percent)} %</span>
          </div>

          <div class="savings-progress">
            <div
              class="savings-progress-fill"
              style="width: ${Math.min(100, percent)}%">
            </div>
          </div>

          <p class="savings-remaining">
            ${completed
              ? "✓ Objectif atteint !"
              : "Encore " +
                money((goal.target - goal.saved) / 100) +
                " à économiser"}
          </p>

          <div class="savings-actions">

            <button
              type="button"
              class="primary-btn"
              data-savings-action="add"
              data-savings-id="${escapeHTML(goal.id)}">
              ＋ Ajouter
            </button>

            <button
              type="button"
              class="secondary-btn"
              data-savings-action="remove"
              data-savings-id="${escapeHTML(goal.id)}">
              − Retirer
            </button>

            <button
              type="button"
              class="secondary-btn"
              data-savings-action="edit"
              data-savings-id="${escapeHTML(goal.id)}">
              Modifier
            </button>

          </div>

        </div>
      `;

    }).join("")
    : '<p class="muted">Aucun objectif d’épargne pour le moment.</p>';
}

// Validation des montants en centimes

function parseSavingsAmount(value) {

  const amount = Math.round(
    Number(String(value).trim().replace(",", ".")) * 100
  );

  return Number.isSafeInteger(amount) && amount > 0
    ? amount
    : null;
}

// Création d'un objectif

$("#savingsForm").addEventListener("submit", e => {

  e.preventDefault();

  if (!currentUser || syncBlocked) return;

  const title = $("#savingsTitle").value.trim();
  const target = parseSavingsAmount(
    $("#savingsTarget").value
  );

  if (!title || !target) {
    toast("Vérifie les informations.");
    return;
  }

  data.savingsGoals.push({
    id: id(),
    title,
    target,
    saved: 0,
    notified: false
  });

  $("#savingsForm").reset();

  save();

  $("#savingsCreateDialog").close();

toast("Objectif d'épargne créé.");
});

// Gestion des objectifs

$("#savingsList").addEventListener("click", async e => {

  const button = e.target.closest("[data-savings-action]");

  if (!button || !currentUser || syncBlocked) return;

  const goal = data.savingsGoals.find(
    g => g.id === button.dataset.savingsId
  );

  if (!goal) return;

  const action = button.dataset.savingsAction;

  if (action === "delete") {

    const userId = currentUser.id;

const confirmed = await pulseConfirm({
  title: "Supprimer cet objectif d'épargne ?",
  message: goal.title + " sera définitivement supprimé avec son suivi d'épargne.",
  confirmText: "Supprimer l'objectif",
  danger: true
});

if (!confirmed ||
    !currentUser ||
    currentUser.id !== userId ||
    syncBlocked) return;

    data.savingsGoals = data.savingsGoals.filter(
      g => g.id !== goal.id
    );

  } else if (action === "edit") {

    const title = prompt(
      "Nom de l'objectif :", goal.title
    );

    if (title === null || !title.trim()) return;

    const value = prompt(
      "Nouveau montant à atteindre (€) :",
      goal.target / 100
    );

    if (value === null) return;

    const target = parseSavingsAmount(value);

    if (!target) {
      toast("Montant invalide.");
      return;
    }

    goal.title = title.trim().slice(0, 80);
    goal.target = target;

  } else if (action === "add" || action === "remove") {

    const value = prompt(
      action === "add"
        ? "Montant à ajouter (€) :"
        : "Montant à retirer (€) :"
    );

    if (value === null) return;

    const amount = parseSavingsAmount(value);

    if (!amount) {
      toast("Montant invalide.");
      return;
    }

    if (action === "add") {

      if (!Number.isSafeInteger(goal.saved + amount)) {
        toast("Montant trop élevé.");
        return;
      }

      goal.saved += amount;

    } else {

      if (amount > goal.saved) {
        toast("Tu ne peux pas retirer plus que ton épargne.");
        return;
      }

      goal.saved -= amount;

    }

  } else {

    return;

  }

  // Notification lorsque l'objectif est atteint

  if (
    action !== "delete" &&
    goal.saved >= goal.target &&
    !goal.notified
  ) {

    goal.notified = true;

    data.notifications.push({
      id: id(),
      title: "Objectif d'épargne atteint !",
      message: `Bravo ! Tu as atteint ton objectif ${goal.title}.`,
      type: "savings",
      date: new Date().toISOString(),
      read: false
    });

  }

  save();

  toast("Épargne mise à jour.");
});

// Activation du formulaire

$("#savingsForm button[type='submit']").disabled = false;


// PULSE V1.3 - Gestion des abonnements

function renderSubscriptions() {

  const subscriptions = data.subscriptions;

  const active = subscriptions.filter(
    s => s.active
  );

  const yearly = active.reduce((total, s) => {

    return total + (
      s.frequency === "monthly"
        ? s.amount * 12
        : s.amount
    );

  }, 0);

  $("#subscriptionsMonthly").textContent =
    money(yearly / 1200);

  $("#subscriptionsYearly").textContent =
    money(yearly / 100);

  $("#subscriptionsCount").textContent =
    active.length;

  $("#subscriptionsList").innerHTML = subscriptions.length
    ? subscriptions.map(s => `

      <div class="subscription-card ${s.active ? "" : "inactive"}">

        <div class="subscription-card-header">

          <div class="subscription-logo">
            ${getSubscriptionLogo(s.title)}
          </div>

          <div class="subscription-info">

            <h3>${escapeHTML(s.title)}</h3>

            <small>
              ${s.frequency === "monthly"
                ? "Mensuel"
                : "Annuel"}
            </small>

          </div>

          <div class="subscription-price">

            <strong>${money(s.amount / 100)}</strong>

            <small>
              ${s.frequency === "monthly"
                ? "/ mois"
                : "/ an"}
            </small>

          </div>

        </div>

        <div class="subscription-details">

          <span>
            Prochain paiement :
            ${new Date(s.nextDate + "T12:00:00")
              .toLocaleDateString("fr-FR")}
          </span>

          <span class="subscription-status">
            ${s.active ? "Actif" : "Inactif"}
          </span>

        </div>

        <div class="subscription-actions">

          <button
            type="button"
            class="secondary-btn"
            data-subscription-action="toggle"
            data-subscription-id="${escapeHTML(s.id)}">

            ${s.active ? "Désactiver" : "Activer"}

          </button>

          <button
            type="button"
            class="secondary-btn"
            data-subscription-action="edit"
            data-subscription-id="${escapeHTML(s.id)}">
            Modifier
          </button>

          <button
            type="button"
            class="secondary-btn"
            data-subscription-action="delete"
            data-subscription-id="${escapeHTML(s.id)}">
            Supprimer
          </button>

        </div>

      </div>

    `).join("")
    : '<p class="muted">Aucun abonnement enregistré.</p>';
}

// Création d'un abonnement

$("#subscriptionForm").addEventListener("submit", e => {

  e.preventDefault();

  if (!currentUser || syncBlocked) return;

  const title = $("#subscriptionTitle").value.trim();

  const amount = parseSavingsAmount(
    $("#subscriptionAmount").value
  );

  const frequency = $("#subscriptionFrequency").value;
  const nextDate = $("#subscriptionDate").value;

  if (
    !title ||
    !amount ||
    !nextDate ||
    !["monthly", "yearly"].includes(frequency)
  ) {
    toast("Vérifie les informations.");
    return;
  }

  data.subscriptions.push({
    id: id(),
    title,
    amount,
    frequency,
    nextDate,
    billingDay: Number(nextDate.slice(8, 10)),
    active: true
  });

  $("#subscriptionForm").reset();

  save();

  $("#subscriptionCreateDialog").close();

toast("Abonnement enregistré.");
});

// Activation du formulaire

$("#subscriptionForm button[type='submit']").disabled = false;


// PULSE V1.3 - Actions des abonnements

$("#subscriptionsList").addEventListener("click", async e => {

  const button = e.target.closest(
    "[data-subscription-action]"
  );

  if (!button || !currentUser || syncBlocked) return;

  const subscription = data.subscriptions.find(
    s => s.id === button.dataset.subscriptionId
  );

  if (!subscription) return;

  const action = button.dataset.subscriptionAction;

  // Activer ou désactiver

  if (action === "toggle") {

    if (
      !subscription.active &&
      subscription.nextDate < localISODate(new Date())
    ) {
      toast("Modifie la date du prochain paiement avant de réactiver.");
      return;
    }

    subscription.active = !subscription.active;

    save();

    toast(
      subscription.active
        ? "Abonnement activé."
        : "Abonnement désactivé."
    );

  // Supprimer

  } else if (action === "delete") {

    const userId = currentUser.id;

const confirmed = await pulseConfirm({
  title: "Supprimer cet abonnement ?",
  message: subscription.title + " sera supprimé. Les anciennes transactions seront conservées.",
  confirmText: "Supprimer l'abonnement",
  danger: true
});

if (!confirmed ||
    !currentUser ||
    currentUser.id !== userId ||
    syncBlocked) return;

    data.subscriptions = data.subscriptions.filter(
      s => s.id !== subscription.id
    );

    save();

    toast("Abonnement supprimé.");

  // Modifier

  } else if (action === "edit") {

    const title = prompt(
      "Nom de l'abonnement :",
      subscription.title
    );

    if (title === null || !title.trim()) return;

    const value = prompt(
      "Montant de l'abonnement (€) :",
      subscription.amount / 100
    );

    if (value === null) return;

    const amount = parseSavingsAmount(value);

    if (!amount) {
      toast("Montant invalide.");
      return;
    }

    const frequencyValue = prompt(
      "Fréquence : mensuel ou annuel",
      subscription.frequency === "monthly"
        ? "mensuel"
        : "annuel"
    );

    if (frequencyValue === null) return;

    const frequency = frequencyValue.trim().toLowerCase();

    if (!["mensuel", "annuel"].includes(frequency)) {
      toast("Fréquence invalide.");
      return;
    }

    const nextDate = prompt(
      "Prochain paiement (AAAA-MM-JJ) :",
      subscription.nextDate
    );

    if (nextDate === null) return;

    const date = new Date(nextDate + "T12:00:00");

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(nextDate) ||
      !Number.isFinite(date.getTime()) ||
      localISODate(date) !== nextDate ||
      nextDate < localISODate(new Date())
    ) {
      toast("Date invalide ou passée.");
      return;
    }

    subscription.title = title.trim().slice(0, 80);
    subscription.amount = amount;

    subscription.frequency =
      frequency === "mensuel" ? "monthly" : "yearly";

    if (subscription.nextDate !== nextDate) {
      subscription.billingDay = Number(nextDate.slice(8, 10));
    }

    subscription.nextDate = nextDate;

    save();

    toast("Abonnement modifié.");

  }

});

// PULSE V1.3 - Paiements automatiques des abonnements

function getNextSubscriptionDate(subscription) {

  const date = new Date(
    subscription.nextDate + "T12:00:00"
  );

  const billingDay =
    subscription.billingDay || date.getDate();

  const months =
    subscription.frequency === "yearly" ? 12 : 1;

  const next = new Date(
    date.getFullYear(),
    date.getMonth() + months,
    1,
    12
  );

  const lastDay = new Date(
    next.getFullYear(),
    next.getMonth() + 1,
    0
  ).getDate();

  next.setDate(Math.min(billingDay, lastDay));

  return localISODate(next);
}

function checkSubscriptionPayments() {

  if (!currentUser || syncBlocked) return;

  if (pendingSaves > 0 || $("#appShell").inert) return;

  const today = localISODate(new Date());

  let changed = false;
  let paymentCount = 0;

  data.subscriptions.forEach(subscription => {

    if (!subscription.active) return;

    if (!["monthly", "yearly"].includes(
      subscription.frequency
    )) return;

    if (
      !Number.isSafeInteger(subscription.amount) ||
      subscription.amount <= 0
    ) return;

    let iterations = 0;

    while (
      subscription.nextDate &&
      subscription.nextDate <= today &&
      iterations < 120
    ) {

      iterations++;

      const paymentDate = subscription.nextDate;

      const date = new Date(
        paymentDate + "T12:00:00"
      );

      if (
        !Number.isFinite(date.getTime()) ||
        localISODate(date) !== paymentDate
      ) break;

      const nextDate =
        getNextSubscriptionDate(subscription);

      if (nextDate <= paymentDate) break;

      const paymentKey =
        `${subscription.id}-${paymentDate}`;

      if (
        !data.subscriptionHistory.includes(paymentKey) &&
        !data.transactions.some(
          t => t.subscriptionPaymentKey === paymentKey
        )
      ) {

        data.transactions.push({
          id: id(),
          title: subscription.title + " (automatique)",
          amount: subscription.amount / 100,
          type: "expense",
          category: "Abonnements",
          date: date.toISOString(),
          subscriptionPaymentKey: paymentKey
        });

        data.subscriptionHistory.push(paymentKey);

        data.notifications.push({
          id: id(),
          title: "Échéance d'abonnement",
          message:
            `${subscription.title} : dépense prévue de ` +
            `${money(subscription.amount / 100)} ` +
            `enregistrée pour le ${dateLabel(paymentDate)}.`,
          type: "subscription",
          date: new Date().toISOString(),
          read: false
        });

        paymentCount++;

      }

      subscription.nextDate = nextDate;

      changed = true;

    }

  });

  if (changed) {

    save();

    if (paymentCount > 0) {
      toast(
        `${paymentCount} paiement(s) automatique(s) enregistré(s).`
      );
    }

  }

}

// Vérification automatique toutes les 60 secondes

setInterval(checkSubscriptionPayments, 60000);

// Vérification au retour dans PULSE

document.addEventListener("visibilitychange", () => {

  if (!document.hidden) {
    checkSubscriptionPayments();
  }

});

// =========================================
// PULSE - NAVIGATION FINANCES PREMIUM
// =========================================

const financeTabs = document.querySelectorAll(
  "[data-finance-tab]"
);

const financeSections = {
  overview: [
    document.querySelector(".finance-hero"),
    document.querySelector(".finance-charts")
  ],

  transactions: [
    $("#financeForm").closest("article"),
    $("#financeList").closest("article")
  ],

  budgets: [
    $("#budgetForm").closest("article")
  ],

  savings: [
    $("#savingsForm").closest("article")
  ],

  subscriptions: [
    $("#subscriptionForm").closest("article")
  ]
};

function openFinanceTab(tab) {

  if (!financeSections[tab]) return;

  financeTabs.forEach(button => {

    const active = button.dataset.financeTab === tab;

    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));

  });

  Object.entries(financeSections).forEach(([name, sections]) => {

    sections.forEach(section => {

      section.classList.toggle(
        "finance-section-hidden",
        name !== tab
      );

      section.classList.remove("finance-section-enter");

      if (name === tab) {
        void section.offsetWidth;
        section.classList.add("finance-section-enter");
      }

    });

  });

  document.querySelector(".finance-period")
    .classList.toggle(
      "finance-section-hidden",
      !["overview", "transactions", "budgets"].includes(tab)
    );

  if (tab === "overview") {
    renderFinanceCharts();
  }

}

financeTabs.forEach(button => {

  button.addEventListener("click", () => {

    openFinanceTab(button.dataset.financeTab);

  });

});

openFinanceTab("overview");

// PULSE - Raccourcis financiers

financeSections.overview.push(
  $("#financeShortcuts")
);

document.querySelectorAll(
  "[data-finance-shortcut]"
).forEach(button => {

  button.addEventListener("click", () => {

    openFinanceTab(
      button.dataset.financeShortcut
    );

    $("#financeNavigation").scrollIntoView({
      behavior: "auto",
      block: "start"
    });

  });

});

// =========================================
// PULSE - TABLEAU DE BORD FINANCIER
// =========================================

function renderFinanceOverview() {

  // Budgets du mois sélectionné

  const monthlyTransactions = getMonthlyTransactions();

  const budgetTotal = data.budgets.reduce(
    (sum, budget) => sum + Math.round(budget.amount * 100),
    0
  );

  const categories = new Set(
    data.budgets.map(budget => budget.category)
  );

  const budgetSpent = monthlyTransactions
    .filter(t =>
      t.type === "expense" &&
      categories.has(t.category || "Autres")
    )
    .reduce(
      (sum, t) => sum + Math.round(t.amount * 100),
      0
    );

  const percent = budgetTotal > 0
    ? Math.round(budgetSpent / budgetTotal * 100)
    : 0;

  $("#overviewBudget").textContent =
    budgetTotal > 0 ? percent + " %" : "—";

  $("#overviewBudgetBar").style.width =
    Math.min(100, Math.max(0, percent)) + "%";

  $("#overviewBudgetBar").style.background =
    percent >= 100 ? "#fb7185" :
    percent >= 80 ? "#fbbf24" :
    "#a78bfa";

  $("#overviewBudgetInfo").textContent =
    budgetTotal > 0
      ? money(budgetSpent / 100) +
        " sur " + money(budgetTotal / 100)
      : "Aucun budget";

  // Épargne

  const savingsTotal = data.savingsGoals.reduce(
    (sum, goal) => sum + goal.saved,
    0
  );

  const activeGoals = data.savingsGoals.filter(
    goal => goal.saved < goal.target
  ).length;

  $("#overviewSavings").textContent =
    money(savingsTotal / 100);

  $("#overviewSavingsInfo").textContent =
    activeGoals + " objectif(s) en cours";

  // Abonnements actifs

  const activeSubscriptions = data.subscriptions.filter(
    subscription => subscription.active
  );

  const yearlyTotal = activeSubscriptions.reduce(
    (sum, subscription) => sum + (
      subscription.frequency === "monthly"
        ? subscription.amount * 12
        : subscription.amount
    ),
    0
  );

  $("#overviewSubscriptions").textContent =
    money(yearlyTotal / 1200);

  // Prochaine échéance

  const nextPayment = activeSubscriptions
    .filter(subscription => subscription.nextDate)
    .sort((a, b) =>
      a.nextDate.localeCompare(b.nextDate)
    )[0];

  $("#overviewNextPayment").textContent =
    nextPayment
      ? new Date(
          nextPayment.nextDate + "T12:00:00"
        ).toLocaleDateString("fr-FR", {
          day: "numeric",
          month: "short"
        })
      : "—";

  $("#overviewNextPaymentInfo").textContent =
    nextPayment
      ? nextPayment.title + " · " +
        money(nextPayment.amount / 100)
      : "Aucun abonnement actif";

  // Dernières opérations

  const recent = [...monthlyTransactions]
    .sort((a, b) =>
      new Date(b.date) - new Date(a.date)
    )
    .slice(0, 5);

  const list = $("#overviewRecentList");

  list.replaceChildren();

  list.classList.toggle(
    "empty-state",
    recent.length === 0
  );

  if (!recent.length) {
    list.textContent = "Aucune opération ce mois-ci.";
    return;
  }

  recent.forEach(transaction => {

    const income = transaction.type === "income";

    const row = document.createElement("div");
    row.className = "overview-transaction";

    const info = document.createElement("div");
    info.className = "overview-transaction-info";

    const title = document.createElement("strong");
    title.textContent = transaction.title;

    const details = document.createElement("small");
    details.textContent =
      (transaction.category || "Autres") +
      " · " +
      new Date(transaction.date)
        .toLocaleDateString("fr-FR");

    const amount = document.createElement("span");

    amount.className =
      "overview-transaction-amount " +
      (income ? "overview-income" : "overview-expense");

    amount.textContent =
      (income ? "+" : "−") +
      money(transaction.amount);

    info.append(title, details);
    row.append(info, amount);
    list.append(row);

  });

}

// =========================================
// PULSE - PREMIUM CONFIRMATION SYSTEM
// =========================================

function pulseConfirm({
  title = "Confirmation",
  message = "",
  confirmText = "Confirmer",
  danger = true
} = {}) {

  return new Promise(resolve => {

    const dialog = $("#pulseDialog");

    if (dialog.open) {
      resolve(false);
      return;
    }

    const confirmButton = $("#pulseDialogConfirm");
    const cancelButton = $("#pulseDialogCancel");

    $("#pulseDialogTitle").textContent = title;
    $("#pulseDialogMessage").textContent = message;

    confirmButton.textContent = confirmText;

    dialog.classList.toggle("pulse-danger", danger);
    dialog.classList.remove("pulse-dialog-closing");

    dialog.setAttribute(
      "aria-labelledby",
      "pulseDialogTitle"
    );

    dialog.setAttribute(
      "aria-describedby",
      "pulseDialogMessage"
    );

    let closing = false;

    function finish(result) {

      if (closing) return;

      closing = true;

      confirmButton.disabled = true;
      cancelButton.disabled = true;

      dialog.classList.add("pulse-dialog-closing");

      const duration = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches ? 0 : 220;

      setTimeout(() => {

        dialog.close();

        dialog.classList.remove("pulse-dialog-closing");

        confirmButton.disabled = false;
        cancelButton.disabled = false;

        confirmButton.onclick = null;
        cancelButton.onclick = null;
        dialog.oncancel = null;

        resolve(result);

      }, duration);

    }

    confirmButton.onclick = () => finish(true);
    cancelButton.onclick = () => finish(false);

    dialog.oncancel = event => {
      event.preventDefault();
      finish(false);
    };

    dialog.showModal();
    cancelButton.focus({ preventScroll: true });

  });

}

// PULSE - Suppression Premium universelle

async function pulseDelete(collection, itemId, label) {

  if (!currentUser || syncBlocked) return;

  const userId = currentUser.id;

  const item = data[collection].find(
    entry => entry.id === itemId
  );

  if (!item) return;

  const confirmed = await pulseConfirm({
    title: "Supprimer " + label + " ?",
    message: (item.title || item.label || "") +
      ". Cette action est irréversible.",
    confirmText: "Supprimer",
    danger: true
  });

  if (!confirmed ||
      !currentUser ||
      currentUser.id !== userId ||
      syncBlocked) return;

  data[collection] = data[collection].filter(
    entry => entry.id !== itemId
  );

  if (collection === "events" &&
      editingEventId === itemId) {
    resetEventForm();
  }

  save();

  toast("Suppression effectuée.");

}

// PULSE - Formulaire Premium des transactions

$("#openFinanceForm").addEventListener("click", () => {

  if (!currentUser || syncBlocked) return;

  $("#financeCreateDialog").showModal();

});

$("#closeFinanceForm").addEventListener("click", () => {

  $("#financeCreateDialog").close();

});

// PULSE - Formulaire Premium des budgets

$("#openBudgetForm").addEventListener("click", () => {

  if (!currentUser || syncBlocked) return;

  $("#budgetCreateDialog").showModal();

});

$("#closeBudgetForm").addEventListener("click", () => {

  $("#budgetCreateDialog").close();

});

// PULSE - Formulaire Premium de l'épargne

$("#openSavingsForm").addEventListener("click", () => {

  if (!currentUser || syncBlocked) return;

  $("#savingsCreateDialog").showModal();

});

$("#closeSavingsForm").addEventListener("click", () => {

  $("#savingsCreateDialog").close();

});

// PULSE - Formulaire Premium des abonnements

$("#openSubscriptionForm").addEventListener("click", () => {

  if (!currentUser || syncBlocked) return;

  $("#subscriptionCreateDialog").showModal();

});

$("#closeSubscriptionForm").addEventListener("click", () => {

  $("#subscriptionCreateDialog").close();

});

// PULSE - Logos automatiques des abonnements

function getSubscriptionLogo(title) {

  const name = String(title || "")
    .toLowerCase()
    .trim();

  const brands = {
    "netflix": "netflix",
    "spotify": "spotify",
    "disney": "disney",
    "youtube": "youtube",
    "amazon": "amazon",
    "prime video": "amazon",
    "chatgpt": "chatgpt",
    "openai": "chatgpt",
    "apple": "apple",
    "icloud": "apple",
    "canal": "canal",
    "playstation": "playstation",
    "ps plus": "playstation",
    "xbox": "xbox",
    "game pass": "xbox",
    "discord": "discord",
    "twitch": "twitch",
    "snapchat": "snapchat",
    "adobe": "adobe",
    "deezer": "deezer",
    "crunchyroll": "crunchyroll"
  };

  const initial = escapeHTML(
    name.charAt(0).toUpperCase() || "?"
  );

  const brand = Object.keys(brands).find(
    key => name.includes(key)
  );

  if (!brand) return initial;

  return `
    <img
      src="./logos/${brands[brand]}.png"
      class="subscription-brand-image"
      alt=""
      onerror="this.remove()"
      onload="this.nextElementSibling.hidden = true"
    >
    <span>${initial}</span>
  `;
}

// PULSE - Recherche intelligente des abonnements

(() => {

  const catalog = [
    "Netflix",
    "Spotify",
    "Spotify Premium",
    "Discord",
    "Discord Nitro",
    "Disney+",
    "YouTube Premium",
    "Amazon Prime",
    "Prime Video",
    "ChatGPT Plus",
    "Apple Music",
    "Apple TV+",
    "iCloud",
    "Canal+",
    "PlayStation Plus",
    "Xbox Game Pass",
    "Twitch",
    "Snapchat+",
    "Adobe Creative Cloud",
    "Deezer",
    "Crunchyroll"
  ];

  const input = document.getElementById("subscriptionTitle");
  const suggestions = document.getElementById("subscriptionSuggestions");
  const dialog = document.getElementById("subscriptionCreateDialog");

  let results = [];
  let activeIndex = -1;

  function closeSuggestions() {
    suggestions.hidden = true;
    suggestions.innerHTML = "";
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    activeIndex = -1;
    results = [];
  }

  function selectSubscription(name) {
    input.value = name;
    closeSuggestions();
    document.getElementById("subscriptionAmount").focus();
  }

  function updateActiveSuggestion() {

    const rows = suggestions.querySelectorAll(
      ".subscription-suggestion"
    );

    rows.forEach((row, index) => {
      const active = index === activeIndex;

      row.classList.toggle("active", active);
      row.setAttribute("aria-selected", String(active));

      if (active) {
        input.setAttribute("aria-activedescendant", row.id);
        row.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function searchSubscriptions() {

    const query = input.value.trim().toLowerCase();

    closeSuggestions();

    if (!query) return;

    results = catalog
      .filter(name => name.toLowerCase().startsWith(query))
      .sort((a, b) =>
        Number(b.toLowerCase().startsWith(query)) -
        Number(a.toLowerCase().startsWith(query))
      )
      .slice(0, 6);

    if (!results.length) return;

    results.forEach((name, index) => {

      const row = document.createElement("div");

      row.className = "subscription-suggestion";
      row.id = "subscription-option-" + index;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");

      row.innerHTML = `
        <span class="subscription-suggestion-logo">
          ${getSubscriptionLogo(name)}
        </span>

        <span class="subscription-suggestion-name">
          ${escapeHTML(name)}
        </span>

        <span class="subscription-suggestion-arrow">
          <i data-lucide="arrow-up-left"></i>
        </span>
      `;

      row.addEventListener("mousedown", event => {
        event.preventDefault();
      });

      row.addEventListener("click", () => {
        selectSubscription(name);
      });

      suggestions.appendChild(row);
    });

    suggestions.hidden = false;
    input.setAttribute("aria-expanded", "true");

    if (window.lucide) {
      lucide.createIcons();
    }
  }

  input.addEventListener("input", searchSubscriptions);
  input.addEventListener("focus", searchSubscriptions);

  input.addEventListener("keydown", event => {

    if (suggestions.hidden) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % results.length;
      updateActiveSuggestion();
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      activeIndex = activeIndex <= 0
        ? results.length - 1
        : activeIndex - 1;

      updateActiveSuggestion();
    }

    if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      selectSubscription(results[activeIndex]);
    }

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSuggestions();
    }

    if (event.key === "Tab") {
      closeSuggestions();
    }
  });

  document.addEventListener("click", event => {
    if (!event.target.closest(".subscription-search")) {
      closeSuggestions();
    }
  });

  dialog.addEventListener("close", closeSuggestions);

  document.getElementById("subscriptionForm")
    .addEventListener("reset", closeSuggestions);

})();

// ========================================
// PULSE - METEO EN DIRECT
// ========================================

(() => {

  let weatherLocation = {
  name: "Paris",
  latitude: 48.8566,
  longitude: 2.3522
};

try {
  const savedWeatherCity = JSON.parse(
    localStorage.getItem("pulse_weather_city")
  );

  if (
    savedWeatherCity &&
    typeof savedWeatherCity.name === "string" &&
    Number.isFinite(savedWeatherCity.latitude) &&
    Number.isFinite(savedWeatherCity.longitude)
  ) {
    weatherLocation = savedWeatherCity;
  }
} catch (error) {
  console.warn("PULSE - Ville météo :", error);
}

  let weatherLoading = false;

  // PULSE - Recherche des communes françaises

document.addEventListener("DOMContentLoaded", () => {

  const dialog = document.getElementById("weatherLocationDialog");
  const search = document.getElementById("weatherCitySearch");
  const results = document.getElementById("weatherCityResults");
  const status = document.getElementById("weatherSearchStatus");

  let searchTimer;
  let searchVersion = 0;

  // PULSE - Géolocalisation météo

const locationButton = document.getElementById("weatherUseLocation");

locationButton.disabled = false;

locationButton.addEventListener("click", () => {

  if (!navigator.geolocation) {
    status.textContent = "Géolocalisation indisponible.";
    return;
  }

  if (weatherLoading) {
    status.textContent = "Attends la fin de l'actualisation.";
    return;
  }

  clearTimeout(searchTimer);
  const version = ++searchVersion;

  results.replaceChildren();

  locationButton.disabled = true;
  search.disabled = true;

  status.textContent = "Localisation en cours...";

  function unlockLocation() {
    locationButton.disabled = false;
    search.disabled = false;
  }

  navigator.geolocation.getCurrentPosition(

    async position => {

      try {

        if (!dialog.open || version !== searchVersion) return;

        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;

        const params = new URLSearchParams({
          lat: latitude,
          lon: longitude,
          fields: "nom"
        });

        const response = await fetch(
          "https://geo.api.gouv.fr/communes?" + params,
          {
            signal: AbortSignal.timeout(10000)
          }
        );

        if (!response.ok) {
          throw new Error("Commune introuvable");
        }

        const cities = await response.json();

        if (!dialog.open || version !== searchVersion) return;

        if (!cities.length) {
          status.textContent = "Aucune commune française trouvée.";
          return;
        }

        if (weatherLoading) {
          status.textContent = "Attends la fin de l'actualisation.";
          return;
        }

        weatherLocation = {
          name: cities[0].nom,
          latitude: latitude,
          longitude: longitude
        };

        try {
          localStorage.setItem(
            "pulse_weather_city",
            JSON.stringify(weatherLocation)
          );
        } catch (error) {
          console.warn("Sauvegarde météo impossible", error);
        }

        document.getElementById("weatherCity")
          .textContent = weatherLocation.name;

        dialog.close();

        await loadPulseWeather();

      } catch (error) {

        if (dialog.open && version === searchVersion) {
          status.textContent = "Impossible de trouver ta ville.";
        }

      } finally {
        unlockLocation();
      }

    },

    error => {

      unlockLocation();

      if (!dialog.open || version !== searchVersion) return;

      status.textContent = error.code === 1
        ? "Autorisation de localisation refusée."
        : "Position indisponible. Réessaie.";

    },

    {
      enableHighAccuracy: false,
      timeout: 15000,
      maximumAge: 300000
    }

  );

});

  document.getElementById("openWeatherLocation")
    .addEventListener("click", () => {

      document.getElementById("weatherSelectedCity")
        .textContent = weatherLocation.name;

      search.value = "";
      results.replaceChildren();

      status.textContent = "Saisis au moins 2 caractères.";

      dialog.showModal();
    });

  document.getElementById("closeWeatherLocation")
    .addEventListener("click", () => {
      dialog.close();
    });

  dialog.addEventListener("close", () => {
    clearTimeout(searchTimer);
    searchVersion++;
  });

  search.addEventListener("input", () => {

    clearTimeout(searchTimer);

    const query = search.value.trim();
    const version = ++searchVersion;

    results.replaceChildren();

    if (query.length < 2) {
      status.textContent = "Saisis au moins 2 caractères.";
      return;
    }

    status.textContent = "Recherche en cours...";

    searchTimer = setTimeout(async () => {

      try {

        const isPostalCode = /^\d{5}$/.test(query);

        if (/^\d+$/.test(query) && !isPostalCode) {
          status.textContent = "Saisis les 5 chiffres du code postal.";
          return;
        }

        const params = new URLSearchParams({
          fields: "nom,centre,codesPostaux,departement",
          limit: "8"
        });

        params.set(
          isPostalCode ? "codePostal" : "nom",
          query
        );

        if (!isPostalCode) {
          params.set("boost", "population");
        }

        const response = await fetch(
          "https://geo.api.gouv.fr/communes?" + params,
          {
            signal: AbortSignal.timeout(10000)
          }
        );

        if (!response.ok) {
          throw new Error("Recherche indisponible");
        }

        const cities = await response.json();

        if (version !== searchVersion || !dialog.open) return;

        const validCities = cities.filter(city =>
          Array.isArray(city.centre?.coordinates)
        );

        status.textContent = validCities.length
          ? validCities.length + " résultat(s)"
          : "Aucune ville trouvée.";

        validCities.forEach(city => {

          const button = document.createElement("button");

          button.type = "button";
          button.className = "weather-city-option";

          button.innerHTML = `
            <span class="weather-city-option-icon">
              <i data-lucide="map-pin"></i>
            </span>

            <span class="weather-city-option-info">
              <strong></strong>
              <small></small>
            </span>

            <i data-lucide="chevron-right"></i>
          `;

          button.querySelector("strong").textContent =
            city.nom;

          button.querySelector("small").textContent =
            [
              city.codesPostaux?.[0],
              city.departement?.nom
            ].filter(Boolean).join(" · ");

          button.addEventListener("click", async () => {

            if (weatherLoading) {
              status.textContent =
                "Attends la fin de l'actualisation.";
              return;
            }

            weatherLocation = {
              name: city.nom,
              latitude: city.centre.coordinates[1],
              longitude: city.centre.coordinates[0]
            };

            localStorage.setItem(
  "pulse_weather_city",
  JSON.stringify(weatherLocation)
);

            dialog.close();

            document.getElementById("weatherCity")
              .textContent = weatherLocation.name;

            document.getElementById("weatherTemp")
              .textContent = "--°";

            document.getElementById("weatherDescription")
              .textContent = "Chargement...";

            document.getElementById("weatherFeelsLike")
              .textContent = "Ressenti : --°";

            document.getElementById("weatherWind")
              .textContent = "-- km/h";

            document.getElementById("weatherHumidity")
              .textContent = "-- %";

            document.getElementById("weatherRain")
              .textContent = "-- %";

            document.getElementById("weatherForecast")
              .replaceChildren();

            await loadPulseWeather();

          });

          results.appendChild(button);

        });

        if (window.lucide) {
          lucide.createIcons();
        }

      } catch (error) {

        if (version !== searchVersion || !dialog.open) return;

        status.textContent =
          "Recherche impossible. Réessaie plus tard.";

        console.warn("PULSE - Recherche météo :", error);

      }

    }, 350);

  });

});

  function getWeatherCondition(code, isDay = true) {

    if (code === 0) {
      return {
        text: "Ciel dégagé",
        icon: isDay ? "sun" : "moon"
      };
    }

    if (code === 1 || code === 2) {
      return {
        text: "Partiellement nuageux",
        icon: isDay ? "cloud-sun" : "cloud-moon"
      };
    }

    if (code === 3) {
      return {
        text: "Ciel couvert",
        icon: "cloud"
      };
    }

    if ([45, 48].includes(code)) {
      return {
        text: "Brouillard",
        icon: "cloud-fog"
      };
    }

    if ([51, 53, 55, 56, 57].includes(code)) {
      return {
        text: "Bruine",
        icon: "cloud-drizzle"
      };
    }

    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
      return {
        text: "Pluie",
        icon: "cloud-rain"
      };
    }

    if ([71, 73, 75, 77, 85, 86].includes(code)) {
      return {
        text: "Neige",
        icon: "cloud-snow"
      };
    }

    if ([95, 96, 99].includes(code)) {
      return {
        text: "Orages",
        icon: "cloud-lightning"
      };
    }

    return {
      text: "Météo indisponible",
      icon: "cloud"
    };
  }

  function weatherValue(value, unit) {
    return Number.isFinite(value)
      ? Math.round(value) + unit
      : "--" + unit;
  }

  async function loadPulseWeather() {

    if (weatherLoading) return;

    weatherLoading = true;

    const refresh = document.getElementById("weatherRefresh");
    const updated = document.getElementById("weatherUpdated");

    refresh.disabled = true;
    refresh.classList.add("loading");
    updated.textContent = "Actualisation en cours...";

    try {

      const params = new URLSearchParams({
        latitude: weatherLocation.latitude,
        longitude: weatherLocation.longitude,

        current: [
          "temperature_2m",
          "relative_humidity_2m",
          "apparent_temperature",
          "is_day",
          "weather_code",
          "wind_speed_10m"
        ].join(","),

        daily: [
          "weather_code",
          "temperature_2m_max",
          "temperature_2m_min",
          "precipitation_probability_max"
        ].join(","),

        timezone: "auto",
        forecast_days: "5"
      });

      const response = await fetch(
        "https://api.open-meteo.com/v1/forecast?" + params,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(15000)
        }
      );

      if (!response.ok) {
        throw new Error("Erreur météo : " + response.status);
      }

      const weather = await response.json();

      const current = weather.current;
      const daily = weather.daily;

      const condition = getWeatherCondition(
        current.weather_code,
        current.is_day === 1
      );

      document.getElementById("weatherCity").textContent =
        weatherLocation.name;

      document.getElementById("weatherTemp").textContent =
        weatherValue(current.temperature_2m, "°");

      document.getElementById("weatherDescription").textContent =
        condition.text;

      document.getElementById("weatherFeelsLike").textContent =
        "Ressenti : " +
        weatherValue(current.apparent_temperature, "°");

      document.getElementById("weatherWind").textContent =
        weatherValue(current.wind_speed_10m, " km/h");

      document.getElementById("weatherHumidity").textContent =
        weatherValue(current.relative_humidity_2m, " %");

      document.getElementById("weatherRain").textContent =
        weatherValue(daily.precipitation_probability_max[0], " %");

      document.getElementById("weatherIcon").innerHTML =
        `<i data-lucide="${condition.icon}"></i>`;

      const forecast = document.getElementById("weatherForecast");

      forecast.innerHTML = "";

      daily.time.forEach((date, index) => {

        const day = document.createElement("div");

        day.className = "weather-day";

        const dayCondition = getWeatherCondition(
          daily.weather_code[index]
        );

        const dayName = index === 0
          ? "Auj."
          : new Date(date + "T12:00:00")
              .toLocaleDateString("fr-FR", {
                weekday: "short"
              });

        day.innerHTML = `
          <span>${dayName}</span>

          <i data-lucide="${dayCondition.icon}"
             aria-label="${dayCondition.text}"></i>

          <strong>
            ${weatherValue(daily.temperature_2m_max[index], "°")}
          </strong>

          <small>
            ${weatherValue(daily.temperature_2m_min[index], "°")}
          </small>
        `;

        forecast.appendChild(day);

      });

      updated.textContent =
        "Actualisé à " +
        new Date().toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit"
        });

      if (window.lucide) {
        lucide.createIcons();
      }

    } catch (error) {

      console.warn("PULSE - Météo :", error);

      updated.textContent =
        "Actualisation impossible. Réessaie plus tard.";

      if (document.getElementById("weatherTemp").textContent === "--°") {
        document.getElementById("weatherDescription").textContent =
          "Météo indisponible";
      }

    } finally {

      weatherLoading = false;

      refresh.disabled = false;
      refresh.classList.remove("loading");

    }

  }

  document.getElementById("weatherRefresh")
    .addEventListener("click", loadPulseWeather);

  loadPulseWeather();

  // Actualisation automatique toutes les 15 minutes

  setInterval(() => {
    if (!document.hidden) {
      loadPulseWeather();
    }
  }, 15 * 60 * 1000);

})();

// ==========================================
// PULSE - Actualités Premium
// ==========================================

let currentNewsCategory = "general";
let newsRequestId = 0;
const pulseNewsCache = new Map();
const pulseNewsCacheDuration = 5 * 60 * 1000;

async function loadPulseNews(category = "general", force = false) {

    const requestId = ++newsRequestId;
    const list = document.getElementById("newsList");
    const status = document.getElementById("newsStatus");
    const refresh = document.getElementById("newsRefresh");

    currentNewsCategory = category;

    refresh.classList.add("loading");
list.classList.add("news-loading");
status.textContent = "Actualisation...";

    try {

        let result;
let error = null;

const cachedNews = pulseNewsCache.get(category);

if (
  !force &&
  cachedNews &&
  Date.now() - cachedNews.time < pulseNewsCacheDuration
) {
  result = cachedNews.result;
} else {
  const response =
    await supabaseClient.functions.invoke("pulse-news", {
      body: { category }
    });

  result = response.data;
  error = response.error;

  if (!error && Array.isArray(result?.articles)) {
    pulseNewsCache.set(category, {
      time: Date.now(),
      result
    });
  }
}

        if (requestId !== newsRequestId) return;

        if (error) throw error;

        if (!Array.isArray(result?.articles)) {
            throw new Error("Actualités indisponibles");
        }

        list.replaceChildren();
        list.classList.add("news-grid");

        result.articles.forEach(article => {

            let url;

            try {
                url = new URL(article.url);
                if (url.protocol !== "https:") return;
            } catch {
                return;
            }

            const card = document.createElement("a");

            card.className = "news-card";
            card.href = url.href;
            card.target = "_blank";
            card.rel = "noopener noreferrer";

            const content = document.createElement("div");
            content.className = "news-card-content";

            const source = document.createElement("div");
            source.className = "news-card-source";
            source.textContent = article.source || "Actualités";

            const title = document.createElement("h3");
            title.className = "news-card-title";
            title.textContent = decodeNewsText(article.title);

            const description = document.createElement("p");
            description.className = "news-card-description";
            description.textContent = decodeNewsText(article.description);

            const date = document.createElement("div");
            date.className = "news-card-date";

            if (article.publishedAt) {
  const published = new Date(article.publishedAt);

  if (Number.isFinite(published.getTime())) {
    const minutes = Math.max(
      0,
      Math.floor((Date.now() - published.getTime()) / 60000)
    );

    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (minutes < 1) {
      date.textContent = "À l'instant";
    } else if (minutes < 60) {
      date.textContent = `Il y a ${minutes} min`;
    } else if (hours < 24) {
      date.textContent = `Il y a ${hours} h`;
    } else {
      date.textContent = `Il y a ${days} j`;
    }

    date.title = published.toLocaleString("fr-FR");
  }
}

            content.append(source, title);

            if (article.description) {
                content.append(description);
            }

            const footer = document.createElement("div");
footer.className = "news-card-bottom";

const readMore = document.createElement("span");
readMore.className = "news-card-read";
readMore.textContent = "Lire l'article ↗";

footer.append(date, readMore);
content.append(footer);
            // Photo de l'article

const imageContainer = document.createElement("div");
imageContainer.className = "pulse-news-photo";

const fallback = document.createElement("span");
fallback.className = "pulse-news-fallback";
fallback.textContent = "PULSE ACTUALITÉS";

imageContainer.append(fallback);

if (article.image) {

    try {

        const imageUrl = new URL(article.image);

        if (imageUrl.protocol === "https:") {

            const image = document.createElement("img");

            image.src = imageUrl.href;
            image.alt = "";
            image.loading = "lazy";
            image.referrerPolicy = "no-referrer";

            image.addEventListener("error", () => {
                image.remove();
            });

            imageContainer.append(image);

        }

    } catch {
        // Conservation du visuel de remplacement
    }

}

card.append(imageContainer, content);
            list.append(card);

        });

        if (!list.children.length) {
            list.textContent = "Aucun article disponible.";
        }

        status.textContent = "Actualisé à " +
            new Date(result.updatedAt || Date.now())
                .toLocaleTimeString("fr-FR", {
                    hour: "2-digit",
                    minute: "2-digit"
                });

    } catch (error) {

        if (requestId !== newsRequestId) return;

        console.error("PULSE Actualités :", error);

        list.textContent =
            "Les actualités sont temporairement indisponibles.";

        status.textContent = "Connexion indisponible";

    } finally {

        if (requestId === newsRequestId) {
    refresh.classList.remove("loading");
    list.classList.remove("news-loading");
}

    }
}

document.querySelectorAll("[data-news-category]")
    .forEach(button => {

        button.addEventListener("click", () => {

            document.querySelectorAll("[data-news-category]")
                .forEach(item => {
                    item.classList.toggle(
                        "active",
                        item === button
                    );
                });

            loadPulseNews(button.dataset.newsCategory);

        });

    });

document.getElementById("newsRefresh")
    .addEventListener("click", () => {
        loadPulseNews(currentNewsCategory, true);
    });

supabaseClient.auth.getSession().then(({ data }) => {

    if (data.session) {
        loadPulseNews();
    }

});

supabaseClient.auth.onAuthStateChange((event) => {

    if (event === "SIGNED_IN") {
        setTimeout(() => loadPulseNews(), 0);
    }

});

// PULSE - Correction des caractères des actualités

function decodeNewsText(value) {
    const textarea = document.createElement("textarea");

    textarea.innerHTML = String(value || "")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    return textarea.value;
}

// PULSE - Navigation du carrousel Actualités

(() => {

    const list = document.getElementById("newsList");
    const prev = document.getElementById("newsPrev");
    const next = document.getElementById("newsNext");
    const dots = document.getElementById("newsDots");
    const position = document.getElementById("newsPosition");

    function updateCarousel() {

        const cards = [...list.querySelectorAll(".news-card")];

        if (!cards.length) {
            prev.disabled = true;
            next.disabled = true;
            dots.replaceChildren();
            position.textContent = "Aucun article affiché";
            return;
        }

        if (!list.clientWidth) return;

        const gap = parseFloat(
            getComputedStyle(list).columnGap
        ) || 0;

        const step = cards[0].getBoundingClientRect().width + gap;

        const visible = Math.max(
            1,
            Math.floor((list.clientWidth + gap + 1) / step)
        );

        const first = Math.min(
            cards.length - 1,
            Math.max(0, Math.round(list.scrollLeft / step))
        );

        const last = Math.min(cards.length, first + visible);

        const maxScroll = list.scrollWidth - list.clientWidth;

        prev.disabled = list.scrollLeft <= 2;
        next.disabled = list.scrollLeft >= maxScroll - 2;

        position.textContent =
            `${first + 1}–${last} sur ${cards.length} articles`;

        const totalDots = Math.max(
            1,
            cards.length - visible + 1
        );

        const activeDot = Math.min(first, totalDots - 1);

        dots.replaceChildren();

        for (let i = 0; i < totalDots; i++) {

            const dot = document.createElement("span");

            dot.className = "news-dot";

            if (i === activeDot) {
                dot.classList.add("active");
            }

            dot.setAttribute("aria-hidden", "true");

            dots.appendChild(dot);

        }

    }

    function moveCarousel(direction) {

        const card = list.querySelector(".news-card");

        if (!card) return;

        const gap = parseFloat(
            getComputedStyle(list).columnGap
        ) || 0;

        const step = card.getBoundingClientRect().width + gap;

        list.scrollBy({
            left: direction * step,
            behavior: window.matchMedia(
                "(prefers-reduced-motion: reduce)"
            ).matches ? "instant" : "smooth"
        });

    }

    prev.addEventListener("click", () => {
        moveCarousel(-1);
    });

    next.addEventListener("click", () => {
        moveCarousel(1);
    });

    list.addEventListener("scroll", updateCarousel, {
        passive: true
    });

    new ResizeObserver(updateCarousel).observe(list);

    new MutationObserver(() => {
        list.scrollTo({
            left: 0,
            behavior: "instant"
        });
        updateCarousel();
    }).observe(list, {
        childList: true
    });

    updateCarousel();

})();

// PULSE - Préchargement intelligent des actualités

let pulseNewsPreloading = false;

async function preloadPulseNews() {

  if (pulseNewsPreloading || document.hidden) return;

  pulseNewsPreloading = true;

  try {

    const { data } = await supabaseClient.auth.getSession();

    if (!data.session) return;

    const categories = [
      "general",
      "france",
      "world",
      "sports",
      "technology",
      "business"
    ];

    for (const category of categories) {

      if (document.hidden) break;

      if (category === currentNewsCategory) continue;

      const cached = pulseNewsCache.get(category);

      if (
        cached &&
        Date.now() - cached.time < pulseNewsCacheDuration
      ) continue;

      const { data: result, error } =
        await supabaseClient.functions.invoke("pulse-news", {
          body: { category }
        });

      if (!error && Array.isArray(result?.articles)) {

        pulseNewsCache.set(category, {
          time: Date.now(),
          result
        });

      }

      await new Promise(resolve => setTimeout(resolve, 300));

    }

  } catch (error) {

    console.warn("Préchargement actualités :", error);

  } finally {

    pulseNewsPreloading = false;

  }

}

setTimeout(preloadPulseNews, 2000);

supabaseClient.auth.onAuthStateChange(event => {

  if (event === "SIGNED_IN") {
    setTimeout(preloadPulseNews, 2000);
  }

});

// ========================================
// PULSE - Navigation des paramètres
// ========================================

(() => {
  const tabs = document.querySelectorAll("[data-settings-tab]");
  const sections = document.querySelectorAll("[data-settings-section]");

  function openSettingsTab(name, animate = true) {
    const target = Array.from(sections).find(
      section => section.dataset.settingsSection === name
    );

    if (!target) return;

    tabs.forEach(tab => {
      const active = tab.dataset.settingsTab === name;

      tab.classList.toggle("active", active);
      tab.setAttribute("aria-pressed", String(active));
    });

    sections.forEach(section => {
      const active = section === target;

      section.hidden = !active;
      section.style.display = active ? "" : "none";

      section.getAnimations().forEach(animation => {
        animation.cancel();
      });
    });

    if (
      animate &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      target.animate(
        [
          {
            opacity: 0,
            transform: "translateY(8px)"
          },
          {
            opacity: 1,
            transform: "translateY(0)"
          }
        ],
        {
          duration: 240,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)"
        }
      );
    }
  }

  tabs.forEach(tab => {
    tab.addEventListener("click", () => {
      if (tab.classList.contains("active")) return;

      openSettingsTab(tab.dataset.settingsTab);
    });
  });

  openSettingsTab("profile", false);
})();

// =========================================
// PULSE - Gestion de l'apparence
// =========================================

(() => {

  const appearanceKey = "pulse-appearance";

  const defaults = {
    theme: "dark",
    color: "blue",
    animations: true
  };

  let appearance = { ...defaults };

  try {
    const saved = JSON.parse(
      localStorage.getItem(appearanceKey)
    );

    if (saved && typeof saved === "object") {
      appearance = { ...defaults, ...saved };
    }
  } catch {
    appearance = { ...defaults };
  }

  const themes = ["dark", "oled"];

  const colors = [
    "blue",
    "purple",
    "green",
    "red",
    "orange",
    "cyan"
  ];

  function applyAppearance() {

    if (!themes.includes(appearance.theme)) {
      appearance.theme = defaults.theme;
    }

    if (!colors.includes(appearance.color)) {
      appearance.color = defaults.color;
    }

    appearance.animations =
      appearance.animations !== false;

    const root = document.documentElement;

    root.dataset.pulseTheme = appearance.theme;
    root.dataset.pulseColor = appearance.color;

    root.dataset.pulseAnimations =
      appearance.animations ? "on" : "off";

    document
      .querySelectorAll("[data-pulse-theme]")
      .forEach(button => {

        const active =
          button.dataset.pulseTheme === appearance.theme;

        button.classList.toggle("active", active);

        button.setAttribute(
          "aria-pressed",
          String(active)
        );

      });

    document
      .querySelectorAll("[data-pulse-color]")
      .forEach(button => {

        const active =
          button.dataset.pulseColor === appearance.color;

        button.classList.toggle("active", active);

        button.setAttribute(
          "aria-pressed",
          String(active)
        );

      });

    document.getElementById(
      "appearanceAnimations"
    ).checked = appearance.animations;

    try {
      localStorage.setItem(
        appearanceKey,
        JSON.stringify(appearance)
      );
    } catch (error) {
      console.warn("PULSE - Apparence :", error);
    }

  }

  document
    .querySelectorAll("button[data-pulse-theme]")
    .forEach(button => {

      button.addEventListener("click", () => {

        appearance.theme = button.dataset.pulseTheme;

        applyAppearance();

      });

    });

  document
    .querySelectorAll("button[data-pulse-color]")
    .forEach(button => {

      button.addEventListener("click", () => {

        appearance.color = button.dataset.pulseColor;

        applyAppearance();

      });

    });

  document.getElementById("appearanceAnimations")
    .addEventListener("change", event => {

      appearance.animations = event.target.checked;

      applyAppearance();

    });

  document.getElementById("resetAppearance")
    .addEventListener("click", () => {

      appearance = { ...defaults };

      applyAppearance();

      toast("Apparence réinitialisée.");

    });

  applyAppearance();

})();

// ========================================
// PULSE - Connexion individuelle ÉcoleDirecte
// ========================================

document.getElementById("schoolConnectForm")
  .addEventListener("submit", async (e) => {

    e.preventDefault();

    if (!currentUser || syncBlocked ||
        schoolRequestRunning) return;

    const userId = currentUser.id;

    const input = document.getElementById(
      "schoolIcalUrl"
    );

    const button = document.getElementById(
      "schoolConnectBtn"
    );

    const status = document.getElementById(
      "schoolSyncStatus"
    );

    const icalUrl = input.value.trim();

    if (!icalUrl) {
      status.textContent =
        "Colle ton lien ÉcoleDirecte.";
      return;
    }

    schoolRequestRunning = true;
    button.disabled = true;
    input.disabled = true;

    status.textContent =
      "Connexion à ÉcoleDirecte en cours...";

    try {

      const { data: result, error } =
        await supabaseClient.functions.invoke(
          "ecoledirecte-sync",
          {
            body: {
              action: "connect",
              icalUrl: icalUrl
            }
          }
        );

      if (currentUser?.id !== userId ||
          syncBlocked) return;

      if (error || !result?.success ||
          !Array.isArray(result.events)) {
        throw new Error("Connexion impossible.");
      }

      data.schoolSchedule = result.events;

      data.events = data.events.filter(event =>
        event.source !== "ecoledirecte" &&
        !String(event.id).startsWith("ecoledirecte-")
      );

      input.value = "";

      updateSchoolConnection(true);

      status.textContent =
        `${result.events.length} cours importés avec succès.`;

      renderAll();
      save();

      toast("ÉcoleDirecte connecté !");

    } catch {

      if (currentUser?.id === userId) {
        status.textContent =
          "Connexion impossible. Vérifie ton lien iCal.";
      }

    } finally {

      schoolRequestRunning = false;
      button.disabled = false;
      input.disabled = false;
      input.value = "";

    }

  });

  // ========================================
// PULSE - Synchronisation manuelle ÉcoleDirecte
// ========================================

document.getElementById("schoolSyncBtn")
  .addEventListener("click", async () => {

    if (!currentUser || syncBlocked ||
        schoolRequestRunning) return;

    const userId = currentUser.id;

    const button = document.getElementById(
      "schoolSyncBtn"
    );

    const disconnectButton = document.getElementById(
      "schoolDisconnectBtn"
    );

    button.disabled = true;
    disconnectButton.disabled = true;

    try {

      const success = await syncEcoleDirecteEvents();

      if (currentUser?.id !== userId ||
          syncBlocked) return;

      if (success) {

        save();

        await saveQueue;

        if (currentUser?.id === userId &&
            !syncBlocked) {
          toast("Emploi du temps actualisé !");
        }

      } else {

        renderWeek();

        toast("Synchronisation non effectuée.");

      }

    } finally {

      button.disabled = false;
      disconnectButton.disabled = false;

    }

  });

  // ========================================
// PULSE - Déconnexion ÉcoleDirecte
// ========================================

document.getElementById("schoolDisconnectBtn")
  .addEventListener("click", async () => {

    if (!currentUser || syncBlocked ||
        schoolRequestRunning) return;

    const userId = currentUser.id;

    const confirmed = await pulseConfirm({
      title: "Déconnecter ÉcoleDirecte ?",
      message: "Tes cours importés seront retirés de PULSE. Tes événements personnels seront conservés.",
      confirmText: "Déconnecter",
      danger: true
    });

    if (!confirmed ||
        currentUser?.id !== userId ||
        syncBlocked ||
        schoolRequestRunning) return;

    const button = document.getElementById(
      "schoolDisconnectBtn"
    );

    const syncButton = document.getElementById(
      "schoolSyncBtn"
    );

    const status = document.getElementById(
      "schoolSyncStatus"
    );

    schoolRequestRunning = true;
    button.disabled = true;
    syncButton.disabled = true;

    try {

      const { data: result, error } =
        await supabaseClient.functions.invoke(
          "ecoledirecte-sync",
          {
            body: {
              action: "disconnect"
            }
          }
        );

      if (currentUser?.id !== userId) return;

      if (error || !result?.success) {
        throw new Error("Déconnexion impossible.");
      }

      data.schoolSchedule = [];

      data.events = data.events.filter(event =>
        event.source !== "ecoledirecte" &&
        !String(event.id).startsWith("ecoledirecte-")
      );

      updateSchoolConnection(false);

      status.textContent =
        "ÉcoleDirecte déconnecté.";

      renderAll();

      if (syncBlocked) {
        status.textContent =
          "Connexion supprimée, mais sauvegarde des cours bloquée.";
        return;
      }

      save();

      await saveQueue;

      if (currentUser?.id === userId &&
          !syncBlocked) {
        toast("ÉcoleDirecte déconnecté !");
      }

    } catch {

      if (currentUser?.id === userId) {
        status.textContent =
          "Impossible de déconnecter ÉcoleDirecte.";
      }

    } finally {

      schoolRequestRunning = false;
      button.disabled = false;
      syncButton.disabled = false;

    }

  });
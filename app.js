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
  aiConversations: [],
  aiMemory: [],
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
setTimeout(async () => {
  if (currentUser !== user || syncBlocked) return;

  try {
    await syncEcoleDirecteEvents();

    if (currentUser === user && !syncBlocked) {
      renderAll();
    }
  } catch (error) {
    console.error(error);
  }
}, 500);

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
    ? "● Connecté"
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

// ========================================
// PULSE - Notifications ÉcoleDirecte V2
// ========================================

function detectSchoolChanges(previous, incoming) {

  if (!currentUser || syncBlocked) return 0;

  if (!Array.isArray(previous) ||
      !Array.isArray(incoming) ||
      !previous.length ||
      !incoming.length) return 0;

  const today = localISODate(new Date());

  const oldEvents = new Map(
    previous.map(event => [event.id, event])
  );

  const newEvents = new Map(
    incoming.map(event => [event.id, event])
  );

  const changes = [];

  const cancelled = event =>
    String(event.status || "").toUpperCase() === "CANCELLED";

  function notify(title, message) {

    changes.push({
      id: id(),
      title,
      message,
      type: "event",
      date: new Date().toISOString(),
      read: false
    });

  }

  function eventDate(event) {

    return new Date(
      event.date + "T12:00:00"
    ).toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long"
    });

  }

  for (const event of incoming) {

    if (event.date < today) continue;

    const old = oldEvents.get(event.id);

    // Nouvel événement

    if (!old) {

      if (!cancelled(event)) {

        notify(
          "Nouvel événement scolaire",
          `${event.title} — ${eventDate(event)} à ${event.time}.`
        );

      }

      continue;

    }

    // Cours annulé

    if (!cancelled(old) && cancelled(event)) {

      notify(
        "Cours annulé",
        `${event.title} — ${eventDate(event)} à ${event.time}.`
      );

      continue;

    }

    // Cours rétabli

    if (cancelled(old) && !cancelled(event)) {

      notify(
        "Cours rétabli",
        `${event.title} — ${eventDate(event)} à ${event.time}.`
      );

      continue;

    }

    if (cancelled(event)) continue;

    const modifications = [];

    // Changement de date ou d'heure

    if (
      old.date !== event.date ||
      old.time !== event.time ||
      old.endTime !== event.endTime
    ) {

      modifications.push(
        `Nouvel horaire : ${eventDate(event)}, ` +
        `${event.time} - ${event.endTime}`
      );

    }

    // Changement de salle

    if (
      String(old.location || "").trim() !==
      String(event.location || "").trim()
    ) {

      modifications.push(
        `Nouvelle salle : ${event.location || "non renseignée"}`
      );

    }

    // Changement de titre

    if (old.title !== event.title) {

      modifications.push(
        `Ancien intitulé : ${old.title}`
      );

    }

    if (modifications.length) {

      notify(
        "Emploi du temps modifié",
        `${event.title} — ${modifications.join(" · ")}`
      );

    }

  }

  // Événements retirés du calendrier

  const firstDate = incoming
    .map(event => event.date)
    .filter(Boolean)
    .sort()[0];

  const lastDate = incoming
    .map(event => event.date)
    .filter(Boolean)
    .sort()
    .at(-1);

  for (const old of previous) {

    if (old.date < today ||
        old.date < firstDate ||
        old.date > lastDate ||
        cancelled(old)) continue;

    if (!newEvents.has(old.id)) {

      notify(
        "Événement retiré du planning",
        `${old.title} — ${eventDate(old)} à ${old.time}. ` +
        "Vérifie ÉcoleDirecte pour connaître le motif."
      );

    }

  }

  // Protection contre les notifications massives

  if (changes.length > 10) {

    data.notifications.push({
      id: id(),
      title: "Emploi du temps actualisé",
      message:
        `${changes.length} changements détectés. ` +
        "Consulte ton planning scolaire.",
      type: "event",
      date: new Date().toISOString(),
      read: false
    });

  } else {

    data.notifications.push(...changes);

  }

  return changes.length;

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
      
     await syncSchoolNotifications();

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
    ai: "PULSE AI",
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

  const allVisibleEvents = dayEvents.flat();

const firstHour = Math.min(
  7,
  ...allVisibleEvents.map(e => Math.floor(e.start / 60))
);

const lastHour = Math.max(
  21,
  ...allVisibleEvents.map(e =>
    Math.min(23, Math.ceil(e.end / 60) - 1)
  )
);

$("#weekBody").innerHTML = Array.from(
    { length: lastHour - firstHour + 1 },
    (_, index) => {
      const h = index + firstHour;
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
                

                
const tag = "button";

return `
  <${tag}
    class="calendar-event ${e.isSchool ? "school-calendar-event" : ""} ${(e.end - e.start) <= 15 ? "event-mini" : (e.end - e.start) <= 30 ? "event-compact" : (e.end - e.start) <= 45 ? "event-medium" : "event-normal"}"
    type="button"
${e.isSchool
  ? `data-school-event="${escapeHTML(e.id)}"`
  : `data-calendar-event="${escapeHTML(e.id)}"`}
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
  $$("[data-calendar-event]").forEach(b =>
  b.addEventListener("click", () => {
    openEventDetails(b.dataset.calendarEvent);
  })
);

updateCurrentTimeLine();
}
function updateCurrentTimeLine() {
  $$(".current-time-line").forEach(el => el.remove());

  const now = new Date();
  const hour = now.getHours();
  const minutes = now.getMinutes();

  const rows = $$("#weekBody tr");

const row = rows.find(r =>
  r.querySelector(`td[data-hour="${hour}"]`)
);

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

  if (!eventModal.open) {
  eventModal.showModal();
}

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

  if (!eventModal.open) {
  eventModal.showModal();
}
}
function renderEvents(){const sorted=[...data.events].sort((a,b)=>(a.date+(a.time||"")).localeCompare(b.date+(b.time||"")));$("#eventCount").textContent=`${sorted.length} événement${sorted.length>1?"s":""}`;$("#eventList").classList.toggle("empty-state",!sorted.length);$("#eventList").innerHTML=sorted.length?sorted.map(e=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(e.title)}</b><small>${dateLabel(e.date)} · ${escapeHTML(e.time||"Horaire non défini")}${e.endTime?" – "+escapeHTML(e.endTime):""}</small></div><button class="text-btn" data-edit-event="${e.id}">Modifier</button><button class="delete-btn" data-del-event="${e.id}" aria-label="Supprimer">×</button></div>`).join(""):"Aucun événement ajouté.";$$('[data-del-event]').forEach(b=>b.onclick=()=>pulseDelete("events",b.dataset.delEvent,"cet événement"));$$('[data-edit-event]').forEach(b=>b.onclick=()=>editEvent(b.dataset.editEvent));renderWeek();const today=localISODate(new Date()),todayEvents=sorted.filter(e=>e.date===today);$("#dashEvents").classList.toggle("empty-state",!todayEvents.length);$("#dashEvents").innerHTML=todayEvents.length?todayEvents.map(e=>`<div class="data-row"><div class="data-row-main"><b>${escapeHTML(e.title)}</b><small>${escapeHTML(e.time||"Horaire non défini")}${e.endTime?" – "+escapeHTML(e.endTime):""}</small></div></div>`).join(""):"Aucun événement prévu aujourd'hui."}

// PULSE - Résumé intelligent de la journée

function renderDashboardDay() {

  const now = new Date();
  const today = localISODate(now);

  const currentTime = now.toTimeString().slice(0, 5);

  const courses = (data.schoolSchedule || [])
    .filter(e =>
      String(e.title || "").trim() &&
      String(e.status || "").toUpperCase() !== "CANCELLED"
    )
    .map(e => ({ ...e, isSchool: true }));

  const personal = data.events
    .filter(e =>
      e.source !== "ecoledirecte" &&
      !String(e.id).startsWith("ecoledirecte-")
    )
    .map(e => ({ ...e, isSchool: false }));

  const events = [...courses, ...personal]
    .sort((a, b) =>
      (a.date + (a.time || "")).localeCompare(
        b.date + (b.time || "")
      )
    );

  const todayEvents = events.filter(
    e => e.date === today
  );

  $("#dashDayDate").textContent =
    now.toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });

  $("#dashDayCourses").textContent =
    todayEvents.filter(e => e.isSchool).length;

  $("#dashDayPersonal").textContent =
    todayEvents.filter(e => !e.isSchool).length;

  $("#dashDayTasks").textContent =
    data.tasks.filter(t => !t.done).length;

  const container = $("#dashEvents");

  container.classList.toggle(
    "empty-state",
    !todayEvents.length
  );

  container.innerHTML = todayEvents.length
    ? todayEvents.map(e => `
      <div class="dashboard-event-row">

        <div class="dashboard-event-icon">
          <i data-lucide="${
            e.isSchool ? "graduation-cap" : "calendar"
          }"></i>
        </div>

        <div class="dashboard-event-info">
          <strong>${escapeHTML(e.title)}</strong>

          <small>
            ${escapeHTML(e.time || "")}
            ${e.endTime ? " – " + escapeHTML(e.endTime) : ""}
          </small>
        </div>

        <span class="dashboard-event-type">
          ${e.isSchool ? "Cours" : "Personnel"}
        </span>

      </div>
    `).join("")
    : `
      <div class="dashboard-free-day">

        <div class="free-day-icon">
          <i data-lucide="calendar-check"></i>
        </div>

        <strong>Ta journée est libre !</strong>

        <p>Aucun cours ni événement prévu aujourd'hui.</p>

      </div>
    `;

  const next = events.find(e =>
    e.date > today ||
    (e.date === today && e.time >= currentTime)
  );

  $("#dashNextTitle").textContent = next
    ? next.title
    : "Aucun événement à venir";

  $("#dashNextTime").textContent = next
    ? dateLabel(next.date) + " · " + (next.time || "")
    : "Rien de prévu pour le moment.";

  

}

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
function getFocusElapsed() {

  if (!data.timer) return 0;

  const elapsed = Number(data.timer.elapsed) || 0;

  if (data.timer.paused) return elapsed;

  return elapsed + Math.max(
    0,
    Date.now() - data.timer.started
  );

}

function renderTimer() {

  const active = !!data.timer;
  const paused = active && !!data.timer.paused;
  const elapsed = getFocusElapsed();

  const blocked = !currentUser || syncBlocked;

  $("#timerDisplay").textContent = duration(elapsed);

  $("#timerStart").disabled = active || blocked;
  $("#timerPause").disabled = !active || blocked;
  $("#timerStop").disabled = !active || blocked;

  $("#timerLabel").disabled = active;
  $("#focusCategory").disabled = active;

  if (active) {
    $("#timerLabel").value = data.timer.label || "";
    $("#focusCategory").value =
      data.timer.category || "Autre";
  }

  const pauseButton = $("#timerPause");
const pauseState = paused ? "resume" : "pause";

if (pauseButton.dataset.state !== pauseState) {
  pauseButton.dataset.state = pauseState;

  pauseButton.innerHTML = paused
    ? '<i data-lucide="play"></i> Reprendre'
    : '<i data-lucide="pause"></i> Pause';

  if (window.lucide) {
    lucide.createIcons();
  }
}

  $("#timerStatus").textContent = !active
    ? "Prêt à travailler"
    : paused
      ? "Session en pause"
      : "Session en cours";

  const progress = (elapsed % 3600000) / 3600000 * 360;

  $("#focusTimerRing").style.setProperty(
    "--focus-progress",
    progress + "deg"
  );

  $("#focusTimerRing").classList.toggle(
    "running",
    active && !paused
  );

  if (window.lucide) {
    lucide.createIcons();
  }

}
// PULSE Focus - Historique Premium

function formatFocusDuration(seconds) {

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  if (h) return `${h} h${m ? " " + m + " min" : ""}`;
  if (m) return `${m} min${s ? " " + s + " sec" : ""}`;

  return `${s} sec`;

}

function renderSessions() {

  const sessions = data.sessions;

  const total = sessions.reduce(
    (sum, s) => sum + (Number(s.seconds) || 0), 0
  );

  $("#timeTotal").textContent =
    formatFocusDuration(total);

  $("#focusHistoryCount").textContent =
    sessions.length;

  $("#dashTime").textContent =
    `${Math.floor(total / 3600)}h ${String(
      Math.floor(total % 3600 / 60)
    ).padStart(2, "0")}`;

  const categories = {

    "Études": {
      icon: "graduation-cap",
      color: "#34d399",
      bg: "#153a35"
    },

    "Révisions": {
      icon: "book-open",
      color: "#c084fc",
      bg: "#302544"
    },

    "Devoirs": {
      icon: "notebook-pen",
      color: "#fbbf24",
      bg: "#3d3420"
    },

    "Projet personnel": {
      icon: "code",
      color: "#60a5fa",
      bg: "#192f4c"
    },

    "Travail": {
      icon: "briefcase-business",
      color: "#fb923c",
      bg: "#402c20"
    },

    "Autre": {
      icon: "clock",
      color: "#94a3b8",
      bg: "#293548"
    }

  };

  const search = $("#focusSearch").value
    .trim().toLowerCase();

  const filter = $("#focusFilter").value;

  const filtered = sessions.filter(s => {

    const category = s.category || "Autre";

    const matchesSearch =
      (s.label || "").toLowerCase().includes(search);

    const matchesCategory =
      filter === "all" || category === filter;

    return matchesSearch && matchesCategory;

  }).sort((a, b) =>
    new Date(b.date) - new Date(a.date)
  );

  const list = $("#timeList");

  list.classList.toggle(
    "empty-state", !filtered.length
  );

  if (!filtered.length) {

    list.textContent = sessions.length
      ? "Aucune session ne correspond à ta recherche."
      : "Aucune session enregistrée.";

    return;

  }

  const today = new Date().toDateString();

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  let lastDay = "";
  let html = "";

  filtered.forEach(s => {

    const end = new Date(s.date);
    const day = end.toDateString();

    const category = s.category || "Autre";

    const style =
      categories[category] || categories["Autre"];

    if (day !== lastDay) {

      const dayLabel = day === today
        ? "Aujourd'hui"
        : day === yesterday.toDateString()
          ? "Hier"
          : end.toLocaleDateString("fr-FR", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric"
            });

      html += `
        <div class="focus-history-day">
          ${escapeHTML(dayLabel)}
        </div>
      `;

      lastDay = day;

    }

    const endTime = end.toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit"
    });

    html += `
      <div class="focus-session-card"
           style="--session-color:${style.color};
                  --session-bg:${style.bg};">

        <div class="focus-session-icon">
          <i data-lucide="${style.icon}"></i>
        </div>

        <div class="focus-session-info">

          <strong>
            ${escapeHTML(s.label || "Activité sans nom")}
          </strong>

          <span class="focus-session-category">
            ${escapeHTML(category)}
          </span>

          <span class="focus-session-time">
            Terminée à ${endTime}
          </span>

        </div>

        <div class="focus-session-result">

          <span class="focus-session-duration">
            ${formatFocusDuration(s.seconds)}
          </span>

          <span class="focus-session-completed">
            <i data-lucide="check-circle"></i>
            Terminée
          </span>

        </div>

        <button type="button"
        class="focus-session-menu"
        data-edit-session="${escapeHTML(String(s.id))}"
        aria-label="Modifier la session"
        title="Modifier la session">
  <i data-lucide="pencil"></i>
</button>

        <button type="button"
                class="focus-session-menu"
                data-del-session="${escapeHTML(String(s.id))}"
                aria-label="Supprimer la session"
                title="Supprimer la session">
          <i data-lucide="trash-2"></i>
        </button>

      </div>
    `;

  });

  list.innerHTML = html;

  $$("[data-del-session]").forEach(b => {

    b.onclick = () => pulseDelete(
      "sessions",
      b.dataset.delSession,
      "cette session"
    );

  });

  if (window.lucide) {
    lucide.createIcons();
  }

}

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

function renderGoals() {

  const progress = g => Math.max(0,
    Math.min(100, Number(g.progress) || 0));

  const active = data.goals.filter(g => progress(g) < 100);
  const completed = data.goals.filter(g => progress(g) >= 100);

  $("#dashGoals").textContent = active.length;
  $("#goalsActive").textContent = active.length;
  $("#goalsCompleted").textContent = completed.length;

  const colors = {
    Personnel: "#a78bfa",
    Finances: "#22c55e",
    Études: "#3b82f6",
    Sport: "#f97316",
    Projet: "#06b6d4",
    Autre: "#94a3b8"
  };

  function card(g) {

    const p = progress(g);
    const category = g.category || "Personnel";
    const color = colors[category] || colors.Autre;
    const gid = escapeHTML(g.id);

    return `
      <div class="goal-card" style="--goal-color:${color}">

        <div class="goal-card-header">
          <span class="goal-category">
            ${escapeHTML(category)}
          </span>

          <button type="button" class="delete-btn"
            data-del-goal="${gid}">×</button>
        </div>

        <h3>${escapeHTML(g.title)}</h3>

        <div class="goal-meta">
          <span>Priorité : ${escapeHTML(g.priority || "Normale")}</span>
          <span>${escapeHTML(g.deadline || "Sans échéance")}</span>
        </div>

        <div class="goal-progress-label">
          <span>Progression</span>
          <strong>${p}%</strong>
        </div>

        <div class="goal-progress-track">
          <div style="width:${p}%"></div>
        </div>

        <div class="goal-actions">
          <button data-goal-step="-10" data-gid="${gid}">
            − 10%
          </button>

          <button data-goal-step="10" data-gid="${gid}">
            + 10%
          </button>

          <button data-goal-finish="${gid}">
            ${p === 100 ? "Réouvrir" : "✓ Terminer"}
          </button>
        </div>

      </div>
    `;
  }

  $("#goalList").classList.remove("empty-state");

  $("#goalList").innerHTML = active.length
    ? active.map(card).join("")
    : '<p class="muted">Aucun objectif en cours.</p>';

  $("#completedGoalList").innerHTML = completed.length
    ? completed.map(card).join("")
    : '<p class="muted">Aucun objectif terminé.</p>';

  $$("[data-del-goal]").forEach(b => {
    b.onclick = () => pulseDelete(
      "goals", b.dataset.delGoal, "cet objectif"
    );
  });

  $$("[data-goal-step]").forEach(b => {
    b.onclick = () => {
      const g = data.goals.find(
        item => item.id === b.dataset.gid
      );

      if (!g) return;

      g.progress = Math.max(0, Math.min(100,
        progress(g) + Number(b.dataset.goalStep)
      ));

      save();
    };
  });

  $$("[data-goal-finish]").forEach(b => {
    b.onclick = () => {
      const g = data.goals.find(
        item => item.id === b.dataset.goalFinish
      );

      if (!g) return;

      g.progress = progress(g) === 100 ? 0 : 100;

      save();
      toast(g.progress === 100
        ? "Bravo ! Objectif atteint."
        : "Objectif réouvert.");
    };
  });
}
function renderNotes(){$("#noteList").classList.toggle("empty-state",!data.notes.length);$("#noteList").innerHTML=data.notes.length?[...data.notes].reverse().map(n=>`<div class="note-card"><div class="panel-heading"><b>${escapeHTML(n.title)}</b><button class="delete-btn" data-del-note="${n.id}">×</button></div><p>${escapeHTML(n.content)}</p><small class="muted">${new Date(n.date).toLocaleDateString("fr-FR")}</small></div>`).join(""):"Aucune note enregistrée.";$$("[data-del-note]").forEach(b=>b.onclick=()=>pulseDelete("notes",b.dataset.delNote,"cette note"))}
function renderStats(){const seconds=data.sessions.reduce((a,s)=>a+s.seconds,0);$("#statSessions").textContent=data.sessions.length;$("#statHours").textContent=(seconds/3600).toFixed(1).replace(".",",")+" h";$("#statDone").textContent=data.tasks.filter(t=>t.done).length;$("#statNotes").textContent=data.notes.length}
function renderAll() {
  renderNotifications();
  renderProfileAvatar();
  renderTasks();
  renderEvents();
renderUpcomingEvents();
renderDashboardDay();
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
// PULSE Focus - Commandes du chronomètre

$("#timerStart").addEventListener("click", () => {

  if (!currentUser || syncBlocked || data.timer) return;

  data.timer = {
    started: Date.now(),
    elapsed: 0,
    paused: false,
    label: $("#timerLabel").value.trim(),
    category: $("#focusCategory").value
  };

  clearInterval(timerInterval);
  timerInterval = setInterval(renderTimer, 1000);

  save();

});

$("#timerPause").addEventListener("click", () => {

  if (!currentUser || syncBlocked || !data.timer) return;

  if (data.timer.paused) {

    data.timer.started = Date.now();
    data.timer.paused = false;

  } else {

    data.timer.elapsed = getFocusElapsed();
    data.timer.paused = true;

  }

  save();

});

$("#timerStop").addEventListener("click", () => {

  if (!currentUser || syncBlocked || !data.timer) return;

  const seconds = Math.max(
    1,
    Math.round(getFocusElapsed() / 1000)
  );

  data.sessions.push({
    id: id(),
    label: data.timer.label,
    category: data.timer.category || "Autre",
    seconds,
    date: new Date().toISOString()
  });

  data.timer = null;

  clearInterval(timerInterval);
  timerInterval = null;

  $("#timerLabel").value = "";

  save();

  toast("Session enregistrée.");

});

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

// PULSE - Fenêtre de création des objectifs

$("#openGoalForm").addEventListener("click", () => {
  if (!currentUser || syncBlocked) return;
  $("#goalCreateDialog").showModal();
});

$("#closeGoalForm").addEventListener("click", () => {
  $("#goalCreateDialog").close();
});

$("#goalForm").addEventListener("submit", e => {

  e.preventDefault();
  if (!currentUser || syncBlocked) return;

  const title = $("#goalTitle").value.trim();

  if (!title) return;

  data.goals.push({
    id: id(),
    title: title,
    category: $("#goalCategory").value,
    deadline: $("#goalDeadline").value,
    priority: $("#goalPriority").value,
    progress: 0,
    createdAt: new Date().toISOString()
  });

  e.target.reset();

$("#goalCreateDialog").close();

save();
  toast("Objectif créé.");

});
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

const PULSE_VERSION = "1.7.0";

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

  const notifications = [
    ...(data.notifications || []),
    ...getSchoolNotifications()
  ].sort((a, b) =>
    new Date(a.date) - new Date(b.date)
  );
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

$("#markAllNotifications").addEventListener("click", async () => {

  if (!currentUser || syncBlocked) return;

  const userId = currentUser.id;

  const unreadIds = getSchoolNotifications()
    .filter(n => !n.read)
    .map(n => n.id);

  if (unreadIds.length) {

    const { error } = await supabaseClient
      .from("ecoledirecte_notifications")
      .update({
        read_at: new Date().toISOString()
      })
      .eq("user_id", userId)
      .in("id", unreadIds)
      .is("read_at", null);

    if (error) {
      toast("Impossible de marquer les alertes scolaires comme lues.");
      return;
    }

  }

  if (currentUser?.id !== userId ||
      syncBlocked) return;

  data.notifications.forEach(n => {
    n.read = true;
  });

  save();

  await syncSchoolNotifications();

});

// Effacer les notifications

$("#clearNotifications").addEventListener("click", async () => {

  if (!currentUser || syncBlocked) return;

  if (!data.notifications.length &&
      !getSchoolNotifications().length) return;

  if (!confirm("Effacer toutes tes notifications ?")) return;

  const userId = currentUser.id;

  if (getSchoolNotifications().length) {

    const { error } = await supabaseClient
      .from("ecoledirecte_notifications")
      .update({
        dismissed_at: new Date().toISOString()
      })
      .eq("user_id", userId)
      .is("dismissed_at", null);

    if (error) {
      toast("Impossible d'effacer les notifications scolaires.");
      return;
    }

  }

  if (currentUser?.id !== userId ||
      syncBlocked) return;

  schoolServerNotifications = [];
  data.notifications = [];

  save();
  renderNotifications();

  await syncSchoolNotifications();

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

  // PULSE - Actualisation automatique du résumé

setInterval(() => {
  if (!currentUser || document.hidden) return;

  renderDashboardDay();

}, 60000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && currentUser) {
    renderDashboardDay();
  }
});

document.querySelectorAll(".stat-clickable")
  .forEach(card => {
    card.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        card.click();
      }
    });
  });

  // PULSE V1.4 - Salutation dynamique

function updateGreeting() {

  const hour = new Date().getHours();

  let greeting = "Bonjour";

  if (hour >= 12 && hour < 18) {
    greeting = "Bon après-midi";
  } else if (hour >= 18 || hour < 5) {
    greeting = "Bonsoir";
  }

  document.getElementById("greetingText")
    .textContent = greeting;

}

updateGreeting();

setInterval(updateGreeting, 60000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    updateGreeting();
  }
});

// PULSE - Fenêtre événement Premium

const eventModal = document.getElementById("eventModal");

document.getElementById("openEventModal")
  .addEventListener("click", () => {

    if (!currentUser || syncBlocked) return;

    resetEventForm();
    eventModal.showModal();

  });

document.getElementById("closeEventModal")
  .addEventListener("click", () => {

    eventModal.close();
    resetEventForm();

  });

eventModal.addEventListener("close", () => {
  resetEventForm();
});

// PULSE - Calendrier personnalisé

const pulseDatePicker = document.getElementById("pulseDatePicker");
const pulseDateInput = document.getElementById("eventDate");
const pulseDateDisplay = document.getElementById("eventDateDisplay");

let pickerDate = new Date();

function refreshDateDisplay() {
  const value = pulseDateInput.value;

  pulseDateDisplay.textContent = value
    ? new Date(value + "T12:00:00").toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      })
    : "Choisir une date";
}

function selectPulseDate(date) {
  pulseDateInput.value = localISODate(date);
  refreshDateDisplay();
  pulseDatePicker.hidden = true;

  document.getElementById("openDatePicker").focus();
}

function renderPulseDatePicker() {
  const year = pickerDate.getFullYear();
  const month = pickerDate.getMonth();

  document.getElementById("pickerMonthLabel").textContent =
    pickerDate.toLocaleDateString("fr-FR", {
      month: "long",
      year: "numeric"
    });

  const firstDay = new Date(year, month, 1);
  const offset = (firstDay.getDay() + 6) % 7;
  const totalDays = new Date(year, month + 1, 0).getDate();

  const container = document.getElementById("pickerDays");

  container.innerHTML = "";

  for (let i = 0; i < offset; i++) {
    container.appendChild(document.createElement("span"));
  }

  for (let day = 1; day <= totalDays; day++) {
    const date = new Date(year, month, day, 12);
    const value = localISODate(date);

    const button = document.createElement("button");

    button.type = "button";
    button.textContent = day;

    button.setAttribute(
      "aria-label",
      date.toLocaleDateString("fr-FR", {
        dateStyle: "full"
      })
    );

    if (value === localISODate(new Date())) {
      button.classList.add("today");
    }

    if (value === pulseDateInput.value) {
      button.classList.add("selected");
    }

    button.addEventListener("click", () => {
      selectPulseDate(date);
    });

    container.appendChild(button);
  }
}

document.getElementById("openDatePicker")
  .addEventListener("click", () => {

    pickerDate = pulseDateInput.value
      ? new Date(pulseDateInput.value + "T12:00:00")
      : new Date();

    renderPulseDatePicker();

    pulseDatePicker.hidden = false;

    pulseDatePicker.scrollIntoView({
      behavior: "smooth",
      block: "nearest"
    });

  });

document.getElementById("pickerPrev")
  .addEventListener("click", () => {
    pickerDate = new Date(
      pickerDate.getFullYear(),
      pickerDate.getMonth() - 1,
      1
    );

    renderPulseDatePicker();
  });

document.getElementById("pickerNext")
  .addEventListener("click", () => {
    pickerDate = new Date(
      pickerDate.getFullYear(),
      pickerDate.getMonth() + 1,
      1
    );

    renderPulseDatePicker();
  });

document.getElementById("pickerToday")
  .addEventListener("click", () => {
    selectPulseDate(new Date());
  });

document.getElementById("closeDatePicker")
  .addEventListener("click", () => {
    pulseDatePicker.hidden = true;
    document.getElementById("openDatePicker").focus();
  });

new MutationObserver(() => {
  pulseDatePicker.hidden = true;

  if (eventModal.open) {
    refreshDateDisplay();
  }
}).observe(eventModal, {
  attributes: true,
  attributeFilter: ["open"]
});

refreshDateDisplay();

// PULSE - Sélecteur d'heure personnalisé

const pulseTimePicker = document.getElementById("pulseTimePicker");

let activeTimeInput = null;
let activeTimeButton = null;
let selectedHour = 9;
let selectedMinute = 0;

function formatPulseTime(hour, minute) {
  return String(hour).padStart(2, "0") + ":" +
         String(minute).padStart(2, "0");
}

function refreshTimeDisplays() {
  document.getElementById("eventTimeDisplay").textContent =
    document.getElementById("eventTime").value || "09:00";

  document.getElementById("eventEndTimeDisplay").textContent =
    document.getElementById("eventEndTime").value || "10:00";
}

function renderPulseTimePicker() {
  document.getElementById("pickerHour").textContent =
    String(selectedHour).padStart(2, "0");

  document.getElementById("pickerMinute").textContent =
    String(selectedMinute).padStart(2, "0");

  document.getElementById("confirmTimePicker").textContent =
    "Valider · " + formatPulseTime(selectedHour, selectedMinute);

  pulseTimePicker.querySelectorAll("[data-minute]").forEach(button => {
    button.classList.toggle(
      "selected",
      Number(button.dataset.minute) === selectedMinute
    );
  });
}

function openPulseTimePicker(inputId, buttonId, title) {
  activeTimeInput = document.getElementById(inputId);
  activeTimeButton = document.getElementById(buttonId);

  const [hour, minute] = (activeTimeInput.value || "09:00")
    .split(":").map(Number);

  selectedHour = hour;
  selectedMinute = minute;

  document.getElementById("timePickerHeading").textContent = title;

  pulseDatePicker.hidden = true;

  renderPulseTimePicker();

  pulseTimePicker.hidden = false;

  pulseTimePicker.scrollIntoView({
    behavior: "smooth",
    block: "nearest"
  });
}

document.getElementById("openStartTimePicker")
  .addEventListener("click", () => {
    openPulseTimePicker(
      "eventTime",
      "openStartTimePicker",
      "Heure de début"
    );
  });

document.getElementById("openEndTimePicker")
  .addEventListener("click", () => {
    openPulseTimePicker(
      "eventEndTime",
      "openEndTimePicker",
      "Heure de fin"
    );
  });

document.getElementById("hourUp")
  .addEventListener("click", () => {
    selectedHour = (selectedHour + 1) % 24;
    renderPulseTimePicker();
  });

document.getElementById("hourDown")
  .addEventListener("click", () => {
    selectedHour = (selectedHour + 23) % 24;
    renderPulseTimePicker();
  });

document.getElementById("minuteUp")
  .addEventListener("click", () => {
    selectedMinute = (selectedMinute + 1) % 60;
    renderPulseTimePicker();
  });

document.getElementById("minuteDown")
  .addEventListener("click", () => {
    selectedMinute = (selectedMinute + 59) % 60;
    renderPulseTimePicker();
  });

pulseTimePicker.querySelectorAll("[data-minute]").forEach(button => {
  button.addEventListener("click", () => {
    selectedMinute = Number(button.dataset.minute);
    renderPulseTimePicker();
  });
});

function closePulseTimePicker() {
  pulseTimePicker.hidden = true;

  if (activeTimeButton) {
    activeTimeButton.focus();
  }
}

document.getElementById("confirmTimePicker")
  .addEventListener("click", () => {
    if (!activeTimeInput) return;

    activeTimeInput.value =
      formatPulseTime(selectedHour, selectedMinute);

    refreshTimeDisplays();
    closePulseTimePicker();
  });

document.getElementById("closeTimePicker")
  .addEventListener("click", closePulseTimePicker);

document.getElementById("openDatePicker")
  .addEventListener("click", () => {
    pulseTimePicker.hidden = true;
  });

new MutationObserver(() => {
  pulseTimePicker.hidden = true;
  activeTimeInput = null;
  activeTimeButton = null;

  if (eventModal.open) {
    refreshTimeDisplays();
  }
}).observe(eventModal, {
  attributes: true,
  attributeFilter: ["open"]
});

refreshTimeDisplays();

// PULSE - Gestion des événements depuis le calendrier

let selectedCalendarEvent = null;

const eventDetailsModal =
  document.getElementById("eventDetailsModal");

function openEventDetails(eventId) {
  if (!currentUser || syncBlocked) return;

  const event = data.events.find(e => e.id === eventId);

  if (!event) return;

  selectedCalendarEvent = eventId;

  document.getElementById("eventDetailsTitle").textContent =
    event.title;

  document.getElementById("eventDetailsDate").textContent =
    new Date(event.date + "T12:00:00").toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    });

  document.getElementById("eventDetailsTime").textContent =
    event.time + " – " + (event.endTime || event.time);

    const toMinutes = time => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

const duration = event.time && event.endTime
  ? toMinutes(event.endTime) - toMinutes(event.time)
  : 0;

const hours = Math.floor(duration / 60);
const minutes = duration % 60;

document.getElementById("eventDetailsDuration").textContent =
  duration > 0
    ? "Durée : " +
      (hours ? hours + " h " : "") +
      (minutes ? minutes + " min" : "")
    : "Durée non précisée";

  document.getElementById("eventDetailsReminder").textContent =
    !event.reminder || event.reminder === "none"
      ? "Aucun rappel"
      : event.reminder === "0"
        ? "À l'heure de l'événement"
        : event.reminder + " minutes avant";

  if (!eventDetailsModal.open) {
    eventDetailsModal.showModal();
  }
}

document.getElementById("closeEventDetails")
  .addEventListener("click", () => {
    eventDetailsModal.close();
  });

document.getElementById("editSelectedEvent")
  .addEventListener("click", () => {
    if (!currentUser || syncBlocked || !selectedCalendarEvent) return;

    eventDetailsModal.close();
    editEvent(selectedCalendarEvent);
  });

document.getElementById("deleteSelectedEvent")
  .addEventListener("click", async () => {
    if (!currentUser || syncBlocked || !selectedCalendarEvent) return;

    const eventId = selectedCalendarEvent;

    eventDetailsModal.close();

    await pulseDelete("events", eventId, "événement");
  });

  // PULSE - Détails des cours ÉcoleDirecte

const schoolDetailsModal =
  document.getElementById("schoolDetailsModal");

function openSchoolDetails(eventId) {

  if (!currentUser || syncBlocked) return;

  const course = data.schoolSchedule.find(
    e => e.id === eventId
  );

  if (!course) return;

  $("#schoolDetailsTitle").textContent = course.title;

  $("#schoolDetailsDate").textContent =
    new Date(course.date + "T12:00:00")
      .toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      });

  $("#schoolDetailsTime").textContent =
    course.time + " – " + (course.endTime || "Non précisée");

  const toMinutes = time => {
    const [h, m] = time.split(":").map(Number);
    return h * 60 + m;
  };

  const duration = course.time && course.endTime
    ? toMinutes(course.endTime) - toMinutes(course.time)
    : 0;

  const hours = Math.floor(duration / 60);
  const minutes = duration % 60;

  $("#schoolDetailsDuration").textContent =
    duration > 0
      ? "Durée : " +
        (hours ? hours + " h " : "") +
        (minutes ? minutes + " min" : "")
      : "Durée non précisée";

  $("#schoolLocationRow").hidden =
    !course.location?.trim();

  $("#schoolDetailsLocation").textContent =
    course.location || "";

  $("#schoolDescriptionRow").hidden =
    !course.description?.trim();

  $("#schoolDetailsDescription").textContent =
    course.description || "";

  if (!schoolDetailsModal.open) {
    schoolDetailsModal.showModal();
  }
}

$("#closeSchoolDetails").addEventListener("click", () => {
  schoolDetailsModal.close();
});

$("#weekBody").addEventListener("click", event => {

  const button = event.target.closest("[data-school-event]");

  if (!button) return;

  openSchoolDetails(button.dataset.schoolEvent);
});

// PULSE - Paramètres ÉcoleDirecte

const schoolSettingsModal =
  document.getElementById("schoolSettingsModal");

document.getElementById("openSchoolSettings")
  .addEventListener("click", () => {

    if (!currentUser || syncBlocked) return;

    if (!schoolSettingsModal.open) {
      schoolSettingsModal.showModal();
    }

  });

document.getElementById("closeSchoolSettings")
  .addEventListener("click", () => {
    schoolSettingsModal.close();
  });

schoolSettingsModal.addEventListener("close", () => {
  document.getElementById("schoolIcalUrl").value = "";
});

// PULSE Focus - Filtres de l'historique

$("#focusSearch").disabled = false;
$("#focusFilter").disabled = false;

$("#focusSearch").addEventListener(
  "input", renderSessions
);

$("#focusFilter").addEventListener(
  "change", renderSessions
);

/* ========================================
   PULSE - SELECT PREMIUM
======================================== */

(() => {

  const controls = new Map();
  let opened = null;

  function makeIcon(name, className) {
    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", name);
    icon.className = className;
    return icon;
  }

  function optionStyle(label) {

    const styles = {
      "Études": ["graduation-cap", "#34d399"],
      "Révisions": ["book-open", "#c084fc"],
      "Devoirs": ["notebook-pen", "#fbbf24"],
      "Projet personnel": ["code", "#60a5fa"],
      "Travail": ["briefcase", "#fb923c"],
      "Haute": ["flag", "#f87171"],
      "Normale": ["flag", "#60a5fa"],
      "Basse": ["flag", "#34d399"],
      "Autre": ["layers", "#94a3b8"],
      "Toutes les catégories": ["filter", "#60a5fa"],
      "Aucun rappel": ["bell-off", "#94a3b8"]
    };

    return styles[label] || ["circle", "#94a3b8"];

  }

  function refreshIcons() {
    if (window.lucide) {
      lucide.createIcons();
    }
  }

  function closeMenu(restoreFocus = false) {

    if (!opened) return;

    const control = opened;

    opened = null;

    control.menu.hidden = true;
    control.wrapper.classList.remove("open");

    control.trigger.setAttribute(
      "aria-expanded", "false"
    );

    if (restoreFocus) {
      control.trigger.focus();
    }

  }

  function syncControl(control) {

    const { select, trigger, value, wrapper } = control;

    const option = select.options[select.selectedIndex];

    value.textContent = option
      ? option.textContent
      : "Sélectionner";

    trigger.disabled = select.matches(":disabled");

    wrapper.hidden = select.hidden;

    if (trigger.disabled && opened === control) {
      closeMenu();
    }

  }

  function positionMenu(control) {

    const rect = control.trigger.getBoundingClientRect();

    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;

    const openAbove = below < 180 && above > below;

    const available = openAbove ? above : below;

    control.menu.style.width =
      Math.min(rect.width, window.innerWidth - 24) + "px";

    control.menu.style.left =
      Math.max(12, Math.min(
        rect.left,
        window.innerWidth - control.menu.offsetWidth - 12
      )) + "px";

    control.menu.style.maxHeight =
      Math.max(40, Math.min(280, available - 6)) + "px";

    control.menu.style.top = openAbove
      ? Math.max(6, rect.top - control.menu.offsetHeight - 6) + "px"
      : rect.bottom + 6 + "px";

  }

  function openMenu(control) {

    if (control.trigger.disabled) return;

    if (opened === control) {
      closeMenu(true);
      return;
    }

    closeMenu();

    const { select, menu, wrapper, trigger } = control;

    menu.replaceChildren();

    Array.from(select.options).forEach((option, index) => {

      if (option.hidden) return;

      const button = document.createElement("button");

      button.type = "button";
      button.className = "pulse-select-option";
      button.disabled = option.disabled ||
        !!option.closest("optgroup:disabled");

      button.setAttribute("role", "option");
      button.setAttribute(
        "aria-selected", String(option.selected)
      );

      const [iconName, color] =
        optionStyle(option.textContent.trim());

      button.style.setProperty("--option-color", color);

      button.appendChild(
        makeIcon(iconName, "pulse-select-icon")
      );

      const label = document.createElement("span");
      label.className = "pulse-select-option-label";
      label.textContent = option.textContent;

      button.appendChild(label);

      if (option.selected) {

        button.classList.add("selected");

        button.appendChild(
          makeIcon("check", "pulse-select-check")
        );

      }

      button.addEventListener("click", () => {

        if (select.matches(":disabled")) {
          closeMenu();
          return;
        }

        const changed = select.selectedIndex !== index;

        select.selectedIndex = index;

        closeMenu(true);
        syncControl(control);

        if (changed) {

          select.dispatchEvent(
            new Event("input", { bubbles: true })
          );

          select.dispatchEvent(
            new Event("change", { bubbles: true })
          );

        }

      });

      menu.appendChild(button);

    });

    opened = control;

    wrapper.classList.add("open");

    trigger.setAttribute("aria-expanded", "true");

    menu.hidden = false;

    refreshIcons();
    positionMenu(control);

    const selected =
      menu.querySelector(".selected:not(:disabled)") ||
      menu.querySelector("button:not(:disabled)");

    if (selected) {
      selected.focus({ preventScroll: true });
      selected.scrollIntoView({ block: "nearest" });
    }

  }

  function enhanceSelect(select) {

    if (controls.has(select)) return;

    if (select.multiple || select.size > 1) return;

    const wrapper = document.createElement("div");
    wrapper.className = "pulse-select";

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "pulse-select-trigger";

    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");

    const accessibleLabel =
      select.getAttribute("aria-label") ||
      select.labels?.[0]?.textContent.trim() ||
      "Sélectionner une option";

    trigger.setAttribute("aria-label", accessibleLabel);

    const value = document.createElement("span");
    value.className = "pulse-select-value";

    trigger.appendChild(value);

    trigger.appendChild(
      makeIcon("chevron-down", "pulse-select-arrow")
    );

    const menu = document.createElement("div");
    menu.className = "pulse-select-menu";
    menu.hidden = true;
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", accessibleLabel);

    select.insertAdjacentElement("afterend", wrapper);

    wrapper.appendChild(trigger);

    // Les menus des fenêtres modales restent
    // à l'intérieur de leur fenêtre.

    const host = select.closest("dialog") || document.body;

    host.appendChild(menu);

    const control = {
      select, wrapper, trigger, value, menu
    };

    controls.set(select, control);

    select.style.display = "none";

    trigger.addEventListener("click", () => {
      openMenu(control);
    });

    trigger.addEventListener("keydown", event => {

      if (event.key === "ArrowDown" ||
          event.key === "ArrowUp") {

        event.preventDefault();
        openMenu(control);

      }

    });

    menu.addEventListener("keydown", event => {

      const options = Array.from(
        menu.querySelectorAll("button:not(:disabled)")
      );

      const index = options.indexOf(document.activeElement);

      if (event.key === "ArrowDown") {

        event.preventDefault();

        options[(index + 1) % options.length]?.focus();

      }

      if (event.key === "ArrowUp") {

        event.preventDefault();

        options[
          (index - 1 + options.length) % options.length
        ]?.focus();

      }

      if (event.key === "Home") {
        event.preventDefault();
        options[0]?.focus();
      }

      if (event.key === "End") {
        event.preventDefault();
        options[options.length - 1]?.focus();
      }

      if (event.key === "Escape") {

        event.preventDefault();
        event.stopPropagation();

        closeMenu(true);

      }

      if (event.key === "Tab") {
        closeMenu(true);
      }

    });

    select.addEventListener("change", () => {
      syncControl(control);
    });

    select.addEventListener("input", () => {
      syncControl(control);
    });

    syncControl(control);

  }

  function refreshSelects() {

    let added = false;

    document.querySelectorAll("select").forEach(select => {

      if (!controls.has(select) &&
          !select.multiple &&
          select.size <= 1) {

        enhanceSelect(select);
        added = true;

      }

    });

    controls.forEach((control, select) => {

      if (!select.isConnected) {

        if (opened === control) closeMenu();

        control.menu.remove();
        control.wrapper.remove();

        controls.delete(select);

      } else {

        syncControl(control);

        if (opened === control &&
            !control.trigger.getClientRects().length) {
          closeMenu();
        }

      }

    });

    if (added) refreshIcons();

  }

  document.addEventListener("pointerdown", event => {

    if (!opened) return;

    if (!opened.wrapper.contains(event.target) &&
        !opened.menu.contains(event.target)) {

      closeMenu();

    }

  });

  window.addEventListener("resize", () => {
    closeMenu();
  });

  document.addEventListener("scroll", event => {

    if (opened && !opened.menu.contains(event.target)) {
      closeMenu();
    }

  }, true);

  document.addEventListener("reset", () => {
    setTimeout(refreshSelects, 0);
  });

  refreshSelects();

  // Synchronisation avec les valeurs modifiées
  // automatiquement par PULSE.

  setInterval(refreshSelects, 250);

})();

/* PULSE Focus - Ajout manuel de session */

const focusSessionModal = $("#focusSessionModal");

let focusSessionOwner = null;
let editingFocusSession = null;

function focusLocalTime(date) {

  return String(date.getHours()).padStart(2, "0")
    + ":" +
    String(date.getMinutes()).padStart(2, "0");

}

function getManualSessionTimes() {

  const date = $("#focusSessionDate").value;
  const start = $("#focusSessionStart").value;
  const end = $("#focusSessionEnd").value;

  const original = data.sessions.find(
    s => s.id === editingFocusSession
  );

  if (original) {

    const oldEnd = new Date(original.date);

    const oldStart = new Date(
      original.startedAt ||
      oldEnd.getTime() - original.seconds * 1000
    );

    if (
      date === localISODate(oldEnd) &&
      start === focusLocalTime(oldStart) &&
      end === focusLocalTime(oldEnd)
    ) {
      return {
        startDate: oldStart,
        endDate: oldEnd,
        seconds: original.seconds
      };
    }

  }

  const startDate = new Date(date + "T" + start);
  const endDate = new Date(date + "T" + end);

  const seconds = Math.round(
    (endDate - startDate) / 1000
  );

  return { startDate, endDate, seconds };

}

  

function updateManualSessionDuration() {

  const { seconds, endDate } = getManualSessionTimes();

  const valid = Number.isFinite(seconds)
    && seconds > 0
    && endDate.getTime() <= Date.now();

  $("#focusSessionDuration").textContent = valid
    ? formatFocusDuration(seconds)
    : "—";

  $("#focusSessionSave").disabled = !valid;

}

$("#focusAddSession").disabled = false;

$("#focusAddSession").addEventListener("click", () => {

  if (!currentUser || syncBlocked) return;

  focusSessionOwner = currentUser.id;
  editingFocusSession = null;

  $("#focusSessionForm").reset();

  const now = new Date();

  const start = new Date(now);
  start.setMinutes(Math.max(0, now.getMinutes() - 30));

  $("#focusSessionTitle").textContent =
    "Ajouter une session";

  $("#focusSessionDate").value = localISODate(now);
  $("#focusSessionDate").max = localISODate(now);

  $("#focusSessionStart").value =
    focusLocalTime(start);

  $("#focusSessionEnd").value =
    focusLocalTime(now);

  updateManualSessionDuration();

  if (!focusSessionModal.open) {
    focusSessionModal.showModal();
  }

});

$("#closeFocusSession").addEventListener("click", () => {

  focusSessionModal.close();

});

[
  "#focusSessionDate",
  "#focusSessionStart",
  "#focusSessionEnd"
].forEach(selector => {

  $(selector).addEventListener(
    "input", updateManualSessionDuration
  );

});

$("#focusSessionForm").addEventListener("submit", e => {

  e.preventDefault();

  if (!currentUser || syncBlocked) return;

  if (currentUser.id !== focusSessionOwner) {
    focusSessionModal.close();
    return;
  }

  const label = $("#focusSessionLabel").value.trim();

  const { startDate, endDate, seconds } =
    getManualSessionTimes();

  if (!label) {
    toast("Indique le nom de ton activité.");
    return;
  }

  if (!Number.isFinite(seconds) || seconds <= 0) {
    toast("Vérifie les horaires de ta session.");
    return;
  }

  if (endDate.getTime() > Date.now()) {
    toast("La session ne peut pas être dans le futur.");
    return;
  }

  if (editingFocusSession) {

  const session = data.sessions.find(
    s => s.id === editingFocusSession
  );

  if (!session) return;

  session.label = label;
  session.category = $("#focusSessionCategory").value;

  session.seconds = seconds;
session.date = endDate.toISOString();
session.startedAt = startDate.toISOString();
session.source = "manual";

} else {

  data.sessions.push({
    id: id(),
    label,
    category: $("#focusSessionCategory").value,
    seconds,
    date: endDate.toISOString(),
    startedAt: startDate.toISOString(),
    source: "manual"
  });

}

editingFocusSession = null;

  focusSessionModal.close();

  save();

  toast("Session ajoutée avec succès.");

});

/* PULSE Focus - Modification des sessions */

$("#timeList").addEventListener("click", e => {

  const button = e.target.closest("[data-edit-session]");

  if (!button || !currentUser || syncBlocked) return;

  const session = data.sessions.find(
    s => String(s.id) === button.dataset.editSession
  );

  if (!session) return;

  editingFocusSession = session.id;
  focusSessionOwner = currentUser.id;

  const end = new Date(session.date);

  const start = new Date(
    session.startedAt ||
    end.getTime() - session.seconds * 1000
  );

  $("#focusSessionTitle").textContent =
    "Modifier la session";

  $("#focusSessionLabel").value = session.label || "";

  $("#focusSessionCategory").value =
    session.category || "Autre";

  $("#focusSessionDate").value = localISODate(end);
  $("#focusSessionDate").max = localISODate(new Date());

  $("#focusSessionStart").value = focusLocalTime(start);
  $("#focusSessionEnd").value = focusLocalTime(end);

  const manual = session.source === "manual";

  $("#focusSessionDate").readOnly = false;
$("#focusSessionStart").readOnly = false;
$("#focusSessionEnd").readOnly = false;

  if (manual) {
    updateManualSessionDuration();
  } else {
    $("#focusSessionDuration").textContent =
      formatFocusDuration(session.seconds);

    $("#focusSessionSave").disabled = false;
  }

  focusSessionModal.showModal();

});

focusSessionModal.addEventListener("close", () => {

  editingFocusSession = null;

  $("#focusSessionDate").readOnly = false;
  $("#focusSessionStart").readOnly = false;
  $("#focusSessionEnd").readOnly = false;

});

/* PULSE Focus - Sélecteurs Premium */

(() => {

  const modal = $("#focusSessionModal");

  const fields = [
    ["focusSessionDate", "calendar-days", "Date de la session"],
    ["focusSessionStart", "clock", "Heure de début"],
    ["focusSessionEnd", "clock", "Heure de fin"]
  ];

  const buttons = {};

  const dateHome = pulseDatePicker.parentElement;
  const timeHome = pulseTimePicker.parentElement;

  let focusDateActive = false;

  function refreshFocusPickers() {

    fields.forEach(([id]) => {

      const input = document.getElementById(id);

      buttons[id].querySelector("span").textContent =
        input.type === "date" && input.value
          ? new Date(input.value + "T12:00:00")
              .toLocaleDateString("fr-FR")
          : input.value || "Choisir";

    });

  }

  fields.forEach(([id, icon, title]) => {

    const input = document.getElementById(id);

    input.hidden = true;

    const button = document.createElement("button");

    button.type = "button";
    button.id = id + "Trigger";
    button.className = "pulse-picker-trigger";
    button.setAttribute("aria-label", title);

    button.innerHTML =
      `<span>Choisir</span><i data-lucide="${icon}"></i>`;

    input.after(button);

    buttons[id] = button;

    button.addEventListener("click", () => {

      pulseDatePicker.hidden = true;
      pulseTimePicker.hidden = true;

      if (id === "focusSessionDate") {

        focusDateActive = true;

        modal.appendChild(pulseDatePicker);

        pickerDate = input.value
          ? new Date(input.value + "T12:00:00")
          : new Date();

        renderFocusCalendar();

        pulseDatePicker.hidden = false;

        pulseDatePicker.scrollIntoView({
          block: "nearest",
          behavior: "smooth"
        });

      } else {

        focusDateActive = false;

        modal.appendChild(pulseTimePicker);

        openPulseTimePicker(id, button.id, title);

      }

    });

  });

  function renderFocusCalendar() {

    renderPulseDatePicker();

    const days = $("#pickerDays");
    const input = $("#focusSessionDate");

    const year = pickerDate.getFullYear();
    const month = pickerDate.getMonth();

    days.querySelectorAll("button").forEach(old => {

      const button = old.cloneNode(true);
      const date = new Date(
        year, month, Number(button.textContent), 12
      );

      const value = localISODate(date);

      button.classList.toggle(
        "selected", value === input.value
      );

      button.disabled = value > localISODate(new Date());

      button.addEventListener("click", () => {

        input.value = value;

        pulseDatePicker.hidden = true;
        focusDateActive = false;

        refreshFocusPickers();
        updateManualSessionDuration();

        buttons.focusSessionDate.focus();

      });

      old.replaceWith(button);

    });

  }

  ["pickerPrev", "pickerNext"].forEach(id => {

    document.getElementById(id).addEventListener(
      "click", () => {

        if (modal.open && focusDateActive) {
          renderFocusCalendar();
        }

      }
    );

  });

  $("#pickerToday").addEventListener("click", e => {

    if (!modal.open || !focusDateActive) return;

    e.stopImmediatePropagation();

    $("#focusSessionDate").value =
      localISODate(new Date());

    pulseDatePicker.hidden = true;
    focusDateActive = false;

    refreshFocusPickers();
    updateManualSessionDuration();

  }, true);

  $("#closeDatePicker").addEventListener("click", e => {

    if (!modal.open || !focusDateActive) return;

    e.stopImmediatePropagation();

    pulseDatePicker.hidden = true;
    focusDateActive = false;

    buttons.focusSessionDate.focus();

  }, true);

  $("#confirmTimePicker").addEventListener("click", () => {

    if (!modal.open) return;

    refreshFocusPickers();
    updateManualSessionDuration();

  });

  new MutationObserver(() => {

    if (modal.open) {

      refreshFocusPickers();

    } else {

      focusDateActive = false;

      pulseDatePicker.hidden = true;
      pulseTimePicker.hidden = true;

      dateHome.appendChild(pulseDatePicker);
      timeHome.appendChild(pulseTimePicker);

    }

  }).observe(modal, {
    attributes: true,
    attributeFilter: ["open"]
  });

  refreshFocusPickers();

  if (window.lucide) lucide.createIcons();

})();

/* ========================================
   PULSE FOCUS - VERSION COMPLETE
======================================== */

(() => {

  let focusMode = "stopwatch";
  let focusChart = null;
  let chartSignature = "";
  let goalOwner = null;

  const startButton = $("#timerStart");
  const pauseButton = $("#timerPause");
  const stopButton = $("#timerStop");

  const stopwatchMode = $("#focusStopwatchMode");
  const pomodoroMode = $("#focusPomodoroMode");

  /* PARAMETRES POMODORO */

  const settings = document.createElement("div");

  settings.className = "focus-pomodoro-settings";
  settings.hidden = true;

  settings.innerHTML = `
    <label>
      Concentration (min)
      <input type="number" id="focusWorkMinutes"
             min="1" max="180" value="25">
    </label>

    <label>
      Pause (min)
      <input type="number" id="focusBreakMinutes"
             min="1" max="60" value="5">
    </label>
  `;

  $(".focus-modes").after(settings);

  const phase = document.createElement("p");

  phase.className = "focus-pomodoro-phase";
  phase.hidden = true;

  settings.after(phase);

  pomodoroMode.disabled = false;

  function setFocusMode(mode) {

    focusMode = mode;

    stopwatchMode.classList.toggle(
      "active", mode === "stopwatch"
    );

    pomodoroMode.classList.toggle(
      "active", mode === "pomodoro"
    );

    settings.hidden = mode !== "pomodoro";
    phase.hidden = mode !== "pomodoro";

  }

  stopwatchMode.addEventListener("click", () => {

    if (data.timer) return;

    setFocusMode("stopwatch");
    renderTimer();

  });

  pomodoroMode.addEventListener("click", () => {

    if (data.timer) return;

    setFocusMode("pomodoro");
    renderTimer();

  });

  function workMinutes() {

    return Math.max(1, Math.min(
      180,
      Math.round(Number($("#focusWorkMinutes").value) || 25)
    ));

  }

  function breakMinutes() {

    return Math.max(1, Math.min(
      60,
      Math.round(Number($("#focusBreakMinutes").value) || 5)
    ));

  }

  settings.addEventListener("input", () => {

    if (!data.timer) renderTimer();

  });

  /* OBJECTIF QUOTIDIEN */

  const goalModal = document.createElement("dialog");

  goalModal.id = "focusGoalModal";
  goalModal.className = "panel event-modal";

  goalModal.innerHTML = `
    <button type="button"
            class="event-modal-close"
            id="closeFocusGoal"
            aria-label="Fermer">
      <i data-lucide="x"></i>
    </button>

    <p class="eyebrow">PULSE FOCUS</p>

    <h2>Mon objectif quotidien</h2>

    <p class="muted">
      Définis ton temps de travail idéal chaque jour.
    </p>

    <form id="focusGoalForm">

      <label>
        Objectif en minutes
        <input type="number"
               id="focusGoalMinutes"
               min="1"
               max="1440"
               value="120"
               required>
      </label>

      <button type="submit" class="primary-btn">
        Enregistrer mon objectif
      </button>

    </form>
  `;

  document.body.appendChild(goalModal);

  $("#focusEditGoal").disabled = false;

  function getGoalMinutes() {

    return Math.max(1, Math.min(
      1440, Number(data.focusGoalMinutes) || 120
    ));

  }

  $("#focusEditGoal").addEventListener("click", () => {

    if (!currentUser || syncBlocked) return;

    goalOwner = currentUser.id;

    $("#focusGoalMinutes").value = getGoalMinutes();

    goalModal.showModal();

  });

  $("#closeFocusGoal").addEventListener("click", () => {

    goalModal.close();

  });

  $("#focusGoalForm").addEventListener("submit", e => {

    e.preventDefault();

    if (!currentUser || syncBlocked ||
        currentUser.id !== goalOwner) return;

    data.focusGoalMinutes = Math.max(1, Math.min(
      1440,
      Math.round(Number($("#focusGoalMinutes").value) || 120)
    ));

    goalModal.close();

    save();

    toast("Objectif quotidien enregistré.");

  });

  /* STATISTIQUES */

  function renderFocusStatistics() {

    const now = new Date();
    const today = localISODate(now);

    const monday = new Date(now);

    monday.setHours(0, 0, 0, 0);

    monday.setDate(
      monday.getDate() -
      (monday.getDay() + 6) % 7
    );

    const days = Array.from({ length: 7 }, (_, i) => {

      const date = new Date(monday);

      date.setDate(date.getDate() + i);

      return {
        date: localISODate(date),
        seconds: 0
      };

    });

    let todaySeconds = 0;

    const sessions = currentUser
      ? data.sessions || []
      : [];

    sessions.forEach(session => {

      const date = new Date(session.date);

      if (!Number.isFinite(date.getTime())) return;

      const key = localISODate(date);

      const seconds = Math.max(
        0, Number(session.seconds) || 0
      );

      if (key === today) {
        todaySeconds += seconds;
      }

      const day = days.find(d => d.date === key);

      if (day) day.seconds += seconds;

    });

    const weekSeconds = days.reduce(
      (sum, day) => sum + day.seconds, 0
    );

    $("#focusToday").textContent =
      formatFocusDuration(todaySeconds);

    $("#focusWeek").textContent =
      formatFocusDuration(weekSeconds);

    $("#focusSessions").textContent =
      sessions.length;

    $("#focusWeekTotal").textContent =
      "Temps total : " + formatFocusDuration(weekSeconds);

    /* Progression de l'objectif */

    const target = getGoalMinutes() * 60;

    const percent = Math.min(
      100, todaySeconds / target * 100
    );

    $("#focusGoalCurrent").textContent =
      formatFocusDuration(todaySeconds);

    $("#focusGoalTarget").textContent =
      "/ " + formatFocusDuration(target);

    $("#focusGoalProgress").style.width =
      percent + "%";

    $("#focusGoalMessage").textContent =
      todaySeconds >= target
        ? "Objectif atteint ! Excellent travail."
        : todaySeconds === 0
          ? "Commence ta première session."
          : "Encore " +
            formatFocusDuration(target - todaySeconds) +
            " pour atteindre ton objectif.";

    renderFocusChart(days, today);

  }

  /* GRAPHIQUE HEBDOMADAIRE */

  function renderFocusChart(days, today) {

    if (!window.Chart) return;

    const canvas = $("#focusWeekChart");

    if (!canvas.getClientRects().length) return;

    const signature = JSON.stringify([days, today]);

    if (focusChart && signature === chartSignature) {
      return;
    }

    chartSignature = signature;

    const values = days.map(
      day => day.seconds / 60
    );

    const colors = days.map(
      day => day.date === today
        ? "#60a5fa"
        : "#2563eb"
    );

    if (focusChart) {

      focusChart.data.datasets[0].data = values;
      focusChart.data.datasets[0].backgroundColor = colors;

      focusChart.update();

      return;

    }

    focusChart = new Chart(canvas, {

      type: "bar",

      data: {

        labels: [
          "Lun", "Mar", "Mer", "Jeu",
          "Ven", "Sam", "Dim"
        ],

        datasets: [{
          label: "Temps de travail",
          data: values,
          backgroundColor: colors,
          borderRadius: 7,
          borderSkipped: false,
          maxBarThickness: 34
        }]

      },

      options: {

        responsive: true,
        maintainAspectRatio: false,

        plugins: {

          legend: {
            display: false
          },

          tooltip: {

            displayColors: false,

            callbacks: {

              label: context =>
                formatFocusDuration(
                  Math.round(context.raw * 60)
                )

            }

          }

        },

        scales: {

          x: {

            grid: {
              display: false
            },

            ticks: {
              color: "#94a3b8"
            }

          },

          y: {

            beginAtZero: true,

            suggestedMax: 60,

            grid: {
              color: "#24344c"
            },

            ticks: {

              color: "#94a3b8",

              callback: value =>
                value >= 60
                  ? Number((value / 60).toFixed(1)) + " h"
                  : value + " min"

            }

          }

        }

      }

    });

  }

  /* MOTEUR POMODORO */

  function finishPomodoroPhase() {

    const timer = data.timer;

    if (!timer || !currentUser || syncBlocked) return;

    if (timer.phase === "work") {

      const finishedAt = timer.started +
        Math.max(0, timer.targetMs - (timer.elapsed || 0));

      data.sessions.push({

        id: id(),

        label: timer.label || "Pomodoro",

        category: timer.category || "Autre",

        seconds: Math.round(timer.targetMs / 1000),

        date: new Date(finishedAt).toISOString(),

        source: "pomodoro"

      });

      data.timer = {

        ...timer,

        phase: "break",

        started: Date.now(),

        elapsed: 0,

        paused: true,

        targetMs: timer.breakMs

      };

      save();

      toast("Concentration terminée ! Prends une pause.");

    } else {

      data.timer = null;

      clearInterval(timerInterval);
      timerInterval = null;

      save();

      toast("Pause terminée ! Prêt pour une nouvelle session.");

    }

  }

  /* INTERCEPTION DES COMMANDES POMODORO */

  startButton.addEventListener("click", e => {

    if (focusMode !== "pomodoro") return;

    e.stopImmediatePropagation();

    if (!currentUser || syncBlocked || data.timer) return;

    const work = workMinutes();
    const rest = breakMinutes();

    $("#focusWorkMinutes").value = work;
    $("#focusBreakMinutes").value = rest;

    data.timer = {

      mode: "pomodoro",

      phase: "work",

      started: Date.now(),

      elapsed: 0,

      paused: false,

      targetMs: work * 60000,

      workMs: work * 60000,

      breakMs: rest * 60000,

      label: $("#timerLabel").value.trim() || "Pomodoro",

      category: $("#focusCategory").value

    };

    clearInterval(timerInterval);

    timerInterval = setInterval(renderTimer, 1000);

    save();

  }, true);

  stopButton.addEventListener("click", e => {

    if (data.timer?.mode !== "pomodoro") return;

    e.stopImmediatePropagation();

    if (!currentUser || syncBlocked) return;

    const timer = data.timer;

    const seconds = Math.floor(
      Math.min(getFocusElapsed(), timer.targetMs) / 1000
    );

    if (timer.phase === "work" && seconds > 0) {

      data.sessions.push({

        id: id(),

        label: timer.label,

        category: timer.category,

        seconds,

        date: new Date().toISOString(),

        source: "pomodoro"

      });

    }

    data.timer = null;

    clearInterval(timerInterval);
    timerInterval = null;

    save();

    toast("Pomodoro terminé.");

  }, true);

  /* EXTENSION DU CHRONOMETRE EXISTANT */

  const originalRenderTimer = renderTimer;

  renderTimer = function () {

    originalRenderTimer();

    const timer = data.timer;
    const active = !!timer;

    const blocked = !currentUser || syncBlocked;

    stopwatchMode.disabled = active || blocked;
    pomodoroMode.disabled = active || blocked;

    $("#focusEditGoal").disabled = blocked;

    $("#focusWorkMinutes").disabled = active;
    $("#focusBreakMinutes").disabled = active;

    if (active) {

      setFocusMode(
        timer.mode === "pomodoro"
          ? "pomodoro"
          : "stopwatch"
      );

    }

    const ring = $("#focusTimerRing");

    ring.classList.toggle(
      "pomodoro-break",
      timer?.mode === "pomodoro" &&
      timer.phase === "break"
    );

    if (focusMode !== "pomodoro") return;

    if (!active) {

      $("#timerDisplay").textContent =
        duration(workMinutes() * 60000);

      $("#timerStatus").textContent =
        "Prêt à te concentrer";

      phase.textContent =
        workMinutes() + " min de concentration · " +
        breakMinutes() + " min de pause";

      ring.style.setProperty(
        "--focus-progress", "0deg"
      );

      return;

    }

    const elapsed = getFocusElapsed();

    const remaining = Math.max(
      0, timer.targetMs - elapsed
    );

    $("#timerDisplay").textContent =
      duration(Math.ceil(remaining / 1000) * 1000);

    const resting = timer.phase === "break";

    phase.textContent = resting
      ? "TEMPS DE PAUSE"
      : "SESSION DE CONCENTRATION";

    $("#timerStatus").textContent =
      timer.paused
        ? resting
          ? "Pause prête — clique sur Reprendre"
          : "Session en pause"
        : resting
          ? "Profite de ta pause"
          : "Reste concentré";

    ring.style.setProperty(

      "--focus-progress",

      Math.min(360, elapsed / timer.targetMs * 360) +
      "deg"

    );

    if (remaining <= 0 && !timer.paused && !blocked) {

      finishPomodoroPhase();

    }

  };

  /* ACTUALISATION AUTOMATIQUE */

  const originalRenderSessions = renderSessions;

  renderSessions = function () {

    originalRenderSessions();

    renderFocusStatistics();

  };

  setInterval(() => {

    if (!currentUser) {

      setFocusMode("stopwatch");

      if (goalModal.open) goalModal.close();

    }

    renderFocusStatistics();

  }, 2000);

  if (window.lucide) lucide.createIcons();

  renderTimer();
  renderFocusStatistics();

})();

// =========================================
// PULSE AI - MOTEUR LOCAL V1
// =========================================

(() => {
  const messages = document.getElementById("pulseAiMessages");
  const form = document.getElementById("pulseAiForm");
  const input = document.getElementById("pulseAiInput");
  const page = document.getElementById("page-ai");

  if (!messages || !form || !input || !page) return;

  let owner = null;

  let activeChatId = null;
let restoringChat = false;

const historyButton = document.createElement("button");
historyButton.type = "button";
historyButton.className = "pulse-ai-history-btn";
historyButton.textContent = "Historique";

document.getElementById("pulseAiNewChat")
  .before(historyButton);

const historyDialog = document.createElement("dialog");
historyDialog.className = "pulse-ai-history-dialog";
historyDialog.style.cssText =
  "width:min(480px,92vw);max-height:75vh;overflow:auto;padding:24px;color:inherit;background:#111c2e;border:1px solid #29384d;border-radius:20px;";

page.appendChild(historyDialog);

function recordChatMessage(role, text, source = "local") {
  if (restoringChat || !currentUser ||
      owner !== currentUser || syncBlocked) return;

  if (!Array.isArray(data.aiConversations)) {
    data.aiConversations = [];
  }

  let chat = data.aiConversations.find(
    c => c.id === activeChatId
  );

  if (!chat) {
    if (role !== "user") return;

    chat = {
      id: id(),
      title: text.slice(0, 60),
      date: new Date().toISOString(),
      messages: []
    };

    activeChatId = chat.id;
    data.aiConversations.unshift(chat);
  }

  chat.messages.push({
  role,
  text: String(text).slice(0, 12000),
  source
});

  chat.messages = chat.messages.slice(-100);
  chat.date = new Date().toISOString();

  data.aiConversations.sort(
    (a, b) => b.date.localeCompare(a.date)
  );

  data.aiConversations = data.aiConversations.slice(0, 30);

  save(false);
}


// PULSE AI - Historique 2.0

let historySelectionMode = false;
const selectedChats = new Set();

function showChatHistory() {

  if (!currentUser || owner !== currentUser ||
      syncBlocked || aiActionRunning) return;

  // Mémoriser la position dans l'historique

const previousScroll =
  historyDialog.querySelector(".ai-history-list")?.scrollTop || 0;

historyDialog.replaceChildren();

const chats = data.aiConversations || [];

  const header = document.createElement("div");
  header.className = "ai-history-header";

  const heading = document.createElement("h2");
  heading.textContent = "Historique";

  const selectButton = document.createElement("button");
  selectButton.type = "button";
  selectButton.className = "text-btn";

  selectButton.textContent = historySelectionMode
    ? "Annuler"
    : "Sélectionner";

  selectButton.onclick = () => {
    historySelectionMode = !historySelectionMode;
    selectedChats.clear();
    showChatHistory();
  };

  header.append(heading, selectButton);
  historyDialog.appendChild(header);

  const toolbar = document.createElement("div");
  toolbar.className = "ai-history-toolbar";

  const count = document.createElement("span");

  count.textContent = chats.length + " conversation(s)";

  toolbar.appendChild(count);

  const deleteSelected = document.createElement("button");
  deleteSelected.type = "button";
  deleteSelected.className = "ai-history-delete";

  function updateSelection() {

    count.textContent = historySelectionMode
      ? selectedChats.size + " sélectionnée(s)"
      : chats.length + " conversation(s)";

    deleteSelected.textContent =
      "Supprimer (" + selectedChats.size + ")";

    deleteSelected.disabled = selectedChats.size === 0;

  }

  if (historySelectionMode) {

    const selectAll = document.createElement("button");
    selectAll.type = "button";
    selectAll.className = "text-btn";

    selectAll.textContent =
      selectedChats.size === chats.length && chats.length
        ? "Tout désélectionner"
        : "Tout sélectionner";

    selectAll.onclick = () => {

      if (selectedChats.size === chats.length) {
        selectedChats.clear();
      } else {
        chats.forEach(chat => selectedChats.add(chat.id));
      }

      showChatHistory();

    };

    toolbar.appendChild(selectAll);

  }

  historyDialog.appendChild(toolbar);

  async function deleteChats(ids) {

    const account = currentUser;

    historyDialog.close();

    const confirmed = await pulseConfirm({
      title: "Supprimer les conversations ?",
      message: ids.length +
        " conversation(s) seront définitivement supprimées.",
      confirmText: "Supprimer",
      danger: true
    });

    if (!account ||
        currentUser !== account ||
        owner !== account ||
        syncBlocked ||
        aiActionRunning) return;

    if (!confirmed) {
      showChatHistory();
      return;
    }

    data.aiConversations =
      (data.aiConversations || []).filter(
        chat => !ids.includes(chat.id)
      );

    if (ids.includes(activeChatId)) {
      resetChat();
    }

    selectedChats.clear();
    historySelectionMode = false;

    save(false);

    toast(ids.length + " conversation(s) supprimée(s).");

    showChatHistory();

  }

  const list = document.createElement("div");
  list.className = "ai-history-list";

  if (!chats.length) {

    const empty = document.createElement("p");
    empty.className = "ai-history-empty";
    empty.textContent = "Aucune conversation enregistrée.";

    list.appendChild(empty);

  }

  chats.forEach(chat => {

    const row = document.createElement("div");
    row.className = "ai-history-row";

    row.classList.toggle(
      "selected",
      selectedChats.has(chat.id)
    );

    const checkbox = document.createElement("input");

    checkbox.type = "checkbox";
    checkbox.className = "ai-history-checkbox";
    checkbox.checked = selectedChats.has(chat.id);
    checkbox.setAttribute(
      "aria-label",
      "Sélectionner " + chat.title
    );

    checkbox.onchange = () => {

      if (checkbox.checked) {
        selectedChats.add(chat.id);
      } else {
        selectedChats.delete(chat.id);
      }

      showChatHistory();

    };

    if (historySelectionMode) {
      row.appendChild(checkbox);
    }

    const open = document.createElement("button");

    open.type = "button";
    open.className = "ai-history-open";

    const title = document.createElement("strong");
    title.textContent = chat.title;

    const date = document.createElement("small");
    date.textContent =
      new Date(chat.date).toLocaleDateString("fr-FR");

    open.append(title, date);

    open.onclick = () => {

      if (!currentUser ||
          owner !== currentUser ||
          syncBlocked ||
          aiActionRunning) return;

      if (historySelectionMode) {

        if (selectedChats.has(chat.id)) {
          selectedChats.delete(chat.id);
        } else {
          selectedChats.add(chat.id);
        }

        showChatHistory();
        return;

      }

      stopTyping();
      messages.replaceChildren();

      activeChatId = chat.id;

      aiContext = {
        topic: null,
        question: ""
      };

      restoringChat = true;

      try {

        chat.messages.forEach(m => {

          addMessage(m.role, m.text);

          if (m.role === "user") {

            const q = normalize(m.text);

            const topics = [
              ["cours", /cours|matiere|ecoledirecte/],
              ["planning", /agenda|planning|evenement|horaire|journee/],
              ["taches", /tache|devoir|priorite/],
              ["finances", /argent|finance|solde|budget|depense|revenu/],
              ["productivite", /focus|productivite|session|travail/],
              ["objectifs", /objectif|projet/],
              ["notes", /note|memo/]
            ];

            const topic = topics.find(
              t => t[1].test(q)
            );

            if (topic) {
              aiContext.topic = topic[0];
            }

            aiContext.question = m.text;

          }

        });

      } finally {

        restoringChat = false;

      }

      historyDialog.close();

    };

    row.appendChild(open);

    if (!historySelectionMode) {

      const remove = document.createElement("button");

      remove.type = "button";
      remove.className = "delete-btn";
      remove.textContent = "×";
      remove.title = "Supprimer la conversation";

      remove.onclick = () => deleteChats([chat.id]);

      row.appendChild(remove);

    }

    list.appendChild(row);

  });

  historyDialog.appendChild(list);

  const footer = document.createElement("div");
  footer.className = "ai-history-footer";

  const close = document.createElement("button");

  close.type = "button";
  close.className = "text-btn";
  close.textContent = "Fermer";

  close.onclick = () => {
    historySelectionMode = false;
    selectedChats.clear();
    historyDialog.close();
  };

  footer.appendChild(close);

  if (historySelectionMode) {

    deleteSelected.onclick = () => {
      if (selectedChats.size) {
        deleteChats([...selectedChats]);
      }
    };

    footer.appendChild(deleteSelected);

  }

  updateSelection();

  historyDialog.appendChild(footer);

  if (!historyDialog.open) {
  historyDialog.showModal();
}

// Restaurer la position dans l'historique

list.scrollTop = previousScroll;

}

historyButton.addEventListener("click", () => {

  historySelectionMode = false;
  selectedChats.clear();

  showChatHistory();

});


  let typingTimer = null;
  let aiContext = {
  topic: null,
  question: ""
};

const aiSendButton = form.querySelector('button[type="submit"]');

form.noValidate = true;

const originalSendHTML = aiSendButton?.innerHTML || "";

function stopTyping() {
  page.classList.remove("ai-generating");
  clearInterval(typingTimer);
  typingTimer = null;

  messages.querySelectorAll(".typing").forEach(bubble => {
    bubble.classList.remove("typing");
  });

  if (aiSendButton) {
    aiSendButton.innerHTML = originalSendHTML;
    aiSendButton.classList.remove("ai-stop");
    aiSendButton.title = "Envoyer";

    if (window.lucide) lucide.createIcons();
  }
}

  function normalize(text) {
  return String(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/\b(demian|demin|dmain|demain)\b/g, "demain")
    .replace(/\b(aujourdhui|auj|ajd)\b/g, "aujourd'hui")
    .replace(/\b(cour|coure|courrs)\b/g, "cours")
    .replace(/\b(tach|tahce|tahces)\b/g, "tache")
    .replace(/\b(plannig|planing)\b/g, "planning")
    .replace(/\b(journe|journer)\b/g, "journee")
    .replace(/\b(argen|argant)\b/g, "argent")
    .replace(/\s+/g, " ")
    .trim();
}


// PULSE AI - Mise en forme sécurisée

function formatAiText(text) {

  const fragment = document.createDocumentFragment();

  const lines = String(text).split("\n");

  lines.forEach((line, index) => {

    const heading = line.match(/^#{1,6}\s+(.+)$/);

    const container = document.createElement("span");

    if (heading) {
      container.className = "ai-heading";
      line = heading[1];
    }

    const parts = line.split(
      /(\*\*[^*\n]+\*\*|`[^`\n]+`)/g
    );

    parts.forEach(part => {

      if (part.startsWith("**") &&
          part.endsWith("**")) {

        const strong = document.createElement("strong");

        strong.textContent = part.slice(2, -2);

        container.appendChild(strong);

      } else if (
        part.startsWith("`") &&
        part.endsWith("`")
      ) {

        const code = document.createElement("code");

        code.textContent = part.slice(1, -1);

        container.appendChild(code);

      } else {

        container.appendChild(
          document.createTextNode(part)
        );

      }

    });

    fragment.appendChild(container);

    if (index < lines.length - 1) {
      fragment.appendChild(
        document.createTextNode("\n")
      );
    }

  });

  return fragment;

}


  function addMessage(role, text, source = "local") {
    recordChatMessage(role, text, source);
    const message = document.createElement("div");
    message.className = "pulse-ai-message " + role;

    const name = document.createElement("span");
    name.className = "pulse-ai-message-name";
    name.textContent = role === "user" ? "Toi" : "✦ PULSE AI";

    const bubble = document.createElement("div");
    bubble.className = "pulse-ai-bubble";
    if (role === "assistant" && !restoringChat) {
  stopTyping();

  bubble.textContent = "";
  bubble.classList.add("typing");
  page.classList.add("ai-generating");

  if (aiSendButton) {
  aiSendButton.innerHTML = '<span class="ai-stop-square"></span>';
  aiSendButton.classList.add("ai-stop");
  aiSendButton.title = "Arrêter la génération";
}

  let position = 0;
  const messageOwner = currentUser;

  typingTimer = setInterval(() => {
    if (
      currentUser !== messageOwner ||
      !bubble.isConnected ||
      syncBlocked
    ) {
      stopTyping();
      bubble.classList.remove("typing");
      return;
    }

    const nearBottom =
  messages.scrollHeight -
  messages.scrollTop -
  messages.clientHeight < 100;

position += 3;

bubble.replaceChildren(
  formatAiText(text.slice(0, position))
);

if (nearBottom) {
  messages.scrollTop = messages.scrollHeight;
}

    if (position >= text.length) {
      stopTyping();
      bubble.classList.remove("typing");
    }
  }, 25);

} else {

  if (role === "assistant") {
    bubble.replaceChildren(formatAiText(text));
  } else {
    bubble.textContent = text;
  }

}

    message.append(name, bubble);

    if (role === "assistant") {
  const actions = document.createElement("div");
  actions.className = "pulse-ai-actions";

  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "pulse-ai-copy";
  copyButton.textContent = "⧉ Copier";
  copyButton.title = "Copier la réponse";

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(bubble.textContent);
      copyButton.textContent = "✓ Copié";

      setTimeout(() => {
        copyButton.textContent = "⧉ Copier";
      }, 2000);
    } catch {
      toast("Impossible de copier la réponse.");
    }
  });

  actions.appendChild(copyButton);
  message.appendChild(actions);
}
    messages.appendChild(message);

    messages.scrollTop = messages.scrollHeight;
  }

  function resetChat() {
    if (aiActionRunning) return;

    clearPulseAiImage();
activeChatId = null;
if (historyDialog.open) historyDialog.close();
    aiContext = {
  topic: null,
  question: ""
};
    stopTyping();
    messages.replaceChildren();
    input.value = "";
    owner = currentUser || null;

    if (!owner) return;

    addMessage(
      "assistant",
      `Bonjour${data.name ? " " + data.name : ""} ! 👋\n\nJe suis PULSE AI, ton assistant personnel.\n\nJe peux analyser ton emploi du temps, tes tâches, tes finances et ta productivité.\n\nComment puis-je t'aider aujourd'hui ?`
    );
  }

  // PULSE AI - Compréhension des dates

function getAiDate(q, now = new Date()) {
  const day = new Date(now);

  const weekdays = [
    "dimanche", "lundi", "mardi", "mercredi",
    "jeudi", "vendredi", "samedi"
  ];

  const weekday = q.match(
    /\b(dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)\b/
  );

  if (/apres[- ]demain/.test(q)) {
    day.setDate(day.getDate() + 2);
  } else if (q.includes("demain")) {
    day.setDate(day.getDate() + 1);
  } else if (q.includes("hier")) {
    day.setDate(day.getDate() - 1);
  } else if (weekday) {
    const target = weekdays.indexOf(weekday[1]);
    let offset = (target - day.getDay() + 7) % 7;

    if (offset === 0 && q.includes("prochain")) {
      offset = 7;
    }

    day.setDate(day.getDate() + offset);
  }

  return day;
}

  function getAnswer(question) {
    let q = normalize(question);

const topics = [
  {
    name: "cours",
    pattern: /cours|ecoledirecte|matiere/
  },
  {
    name: "planning",
    pattern: /planning|agenda|emploi du temps|evenement|horaire/
  },
  {
    name: "taches",
    pattern: /tache|priorite|devoir|a faire/
  },
  {
    name: "finances",
    pattern: /finance|argent|solde|depense|revenu|budget|euro/
  },
  {
    name: "productivite",
    pattern: /productivite|travail|focus|session|concentration|revision/
  },
  {
    name: "objectifs",
    pattern: /objectif|projet/
  },
  {
    name: "notes",
    pattern: /note|memo/
  }
];

const detectedTopic = topics.find(topic =>
  topic.pattern.test(q)
);

if (detectedTopic) {
  aiContext.topic = detectedTopic.name;
} else if (
  aiContext.topic &&
  /^(et\b|combien\b|demain\b|hier\b|aujourd'hui\b|apres-demain\b|apres demain\b)/.test(q)
) {
  q = aiContext.topic + " " + q;
}

aiContext.question = question;
    const now = new Date();
    const today = localISODate(now);

    const tasks = data.tasks || [];
    const pending = tasks.filter(t => !t.done);
    const sessions = data.sessions || [];
    const transactions = data.transactions || [];
    const goals = data.goals || [];

    const school = data.schoolSchedule || [];
    const personal = data.events || [];

    function formatTime(seconds) {
      const minutes = Math.floor(seconds / 60);
      return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
    }


    // PULSE AI - Recherche intelligente dans les notes

const noteSearch = q.match(
  /^(?:retrouve|cherche|recherche|trouve|affiche|lis|ouvre)\s+(?:(?:ma|mes|la|les|une)\s+)?notes?\s+(?:sur\s+)?(.+)$/
) || q.match(
  /^(?:retrouve|cherche|recherche|trouve)\s+(.+?)\s+dans\s+(?:mes|les)\s+notes?$/
);

if (noteSearch) {
  aiContext.topic = "notes";

  const keyword = noteSearch[1]
    .replace(/[?!.,]+$/g, "")
    .trim();

  const results = (data.notes || [])
    .map(note => {
      const title = normalize(note.title || "");
      const content = normalize(note.content || "");

      let score = 0;

      if (title === keyword) score += 100;
      if (title.includes(keyword)) score += 50;
      if (content.includes(keyword)) score += 25;

      return { note, score };
    })
    .filter(result => result.score > 0)
    .sort((a, b) => b.score - a.score);

  if (!results.length) {
    return `🔍 Je n'ai trouvé aucune note concernant « ${keyword} ».`;
  }

  return `🔍 ${results.length} note(s) trouvée(s)\n\n` +
    results.slice(0, 5).map(({ note }) =>
      `📝 ${note.title}\n\n${note.content || "Aucun contenu."}`
    ).join("\n\n━━━━━━━━━━━━━━\n\n");
}

    // PULSE AI - Analyse avancée du calendrier

const validCourses = school.filter(e =>
  String(e.title || "").trim() &&
  String(e.status || "").toUpperCase() !== "CANCELLED" &&
  !/repas|pause|recreation/.test(normalize(e.title))
);

// PULSE AI - Détection des créneaux libres

if (/creneau|disponibilite|disponible|libre|temps libre/.test(q)) {
  aiContext.topic = "planning";

  const day = getAiDate(q, now);

  const date = localISODate(day);

  const toMinutes = time => {
    const [h, m] = String(time || "").split(":").map(Number);
    return h * 60 + m;
  };

  const toTime = minutes =>
    String(Math.floor(minutes / 60)).padStart(2, "0") +
    ":" + String(minutes % 60).padStart(2, "0");

  const durationMatch = q.match(/(\d+)\s*(heures?|h\b|minutes?|min\b)/);

  const minimum = durationMatch
    ? Number(durationMatch[1]) *
      (/^h/.test(durationMatch[2]) ? 60 : 1)
    : 30;

  const occupied = [...school, ...personal]
    .filter(e =>
      e.date === date &&
      String(e.status || "").toUpperCase() !== "CANCELLED"
    )
    .map(e => ({
      start: toMinutes(e.time),
      end: toMinutes(e.endTime)
    }))
    .filter(e =>
      Number.isFinite(e.start) &&
      Number.isFinite(e.end) &&
      e.end > e.start
    )
    .sort((a, b) => a.start - b.start);

  const dayEnd = 22 * 60;

  let cursor = date === today
    ? Math.max(8 * 60, now.getHours() * 60 + now.getMinutes() + 1)
    : 8 * 60;

  const free = [];

  for (const event of occupied) {
    if (event.end <= cursor) continue;
    if (event.start >= dayEnd) break;

    if (event.start > cursor) {
      free.push({
        start: cursor,
        end: event.start
      });
    }

    cursor = Math.max(cursor, event.end);
  }

  if (cursor < dayEnd) {
    free.push({
      start: cursor,
      end: dayEnd
    });
  }

  const available = free.filter(
    slot => slot.end - slot.start >= minimum
  );

  if (!available.length) {
    return `📅 Aucun créneau libre d'au moins ${minimum} minutes trouvé pour cette journée.`;
  }

  const total = available.reduce(
    (sum, slot) => sum + slot.end - slot.start, 0
  );

  return `📅 TES CRÉNEAUX LIBRES\n` +
    `${day.toLocaleDateString("fr-FR")}\n\n` +
    available.map(slot =>
      `🟢 ${toTime(slot.start)} — ${toTime(slot.end)} (${formatTime((slot.end - slot.start) * 60)})`
    ).join("\n\n") +
    `\n\n⏱ Temps disponible : ${formatTime(total * 60)}` +
    `\n\n💡 Je te conseille le créneau de ${toTime(available[0].start)} à ${toTime(available[0].end)}.`;
}

if (/prochain cours|prochaine matiere/.test(q)) {
  aiContext.topic = "cours";

  const currentTime = now.toTimeString().slice(0, 5);

  const next = validCourses
    .filter(e =>
      e.date > today ||
      (e.date === today && e.time >= currentTime)
    )
    .sort((a, b) =>
      (a.date + a.time).localeCompare(b.date + b.time)
    )[0];

  if (!next) {
    return "Tu n'as aucun prochain cours enregistré.";
  }

  return `🎓 Ton prochain cours\n\n` +
    `• Matière : ${next.title}\n` +
    `• Date : ${dateLabel(next.date)}\n` +
    `• Début : ${next.time}\n` +
    `• Fin : ${next.endTime || "Non renseignée"}`;
}

if (
  /termine|terminer|finis|finir|commence|commencer|premier cours|dernier cours/.test(q) &&
  !/tache|devoir|objectif|projet|note|session|focus/.test(q)
) {
  aiContext.topic = "cours";

  const day = getAiDate(q, now);

  const courses = validCourses
    .filter(e => e.date === localISODate(day))
    .sort((a, b) => a.time.localeCompare(b.time));

  const label = day.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long"
  });

  if (!courses.length) {
    return `📅 Aucun cours enregistré pour le ${label}.`;
  }

  const first = courses[0];
  const last = [...courses].sort((a, b) =>
    String(b.endTime || b.time)
      .localeCompare(String(a.endTime || a.time))
  )[0];

  return `📅 Tes horaires du ${label}\n\n` +
    `• Tu commences à ${first.time}.\n` +
    `• Tu termines à ${last.endTime || "une heure non renseignée"}.\n\n` +
    `Premier cours : ${first.title}\n` +
    `Dernier cours : ${last.title}\n\n` +
    `Tu as ${courses.length} cours prévus.`;

    }


    // PULSE AI - Organisation intelligente

if (
  /organise|organiser|planifie|planifier|programme ma journee/.test(q) ||
  (/conseil/.test(q) && /journee|planning|agenda|organisation/.test(q))
) {
  const day = getAiDate(q, now);

  const date = localISODate(day);

  const schedule = [...validCourses, ...personal]
    .filter(e => e.date === date)
    .sort((a, b) =>
      String(a.time || "").localeCompare(String(b.time || ""))
    );

  const priorities = { Haute: 0, Normale: 1, Basse: 2 };

  const importantTasks = [...pending]
    .sort((a, b) =>
      (priorities[a.priority] ?? 1) -
      (priorities[b.priority] ?? 1)
    )
    .slice(0, 3);

  let answer = `✨ Ton organisation personnalisée\n\n`;

  answer += day.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long"
  }) + "\n\n";

  answer += "📅 TON PROGRAMME\n\n";

  answer += schedule.length
    ? schedule.map(e =>
        `• ${e.time || "—"} – ${e.endTime || "—"} : ${e.title}`
      ).join("\n")
    : "Aucun événement prévu.";

  answer += "\n\n🎯 TES PRIORITÉS\n\n";

  answer += importantTasks.length
    ? importantTasks.map((t, i) =>
        `${i + 1}. ${t.title} (${t.priority || "Normale"})`
      ).join("\n")
    : "Aucune tâche en attente.";

    const conflicts = [];

for (let i = 0; i < schedule.length; i++) {
  for (let j = i + 1; j < schedule.length; j++) {
    const a = schedule[i];
    const b = schedule[j];

    if (!a.time || !a.endTime ||
        !b.time || !b.endTime) continue;

    if (a.time < b.endTime && b.time < a.endTime) {
      conflicts.push(
        `• ${a.title} (${a.time} – ${a.endTime})\n` +
        `  Chevauche ${b.title} (${b.time} – ${b.endTime})`
      );
    }
  }
}

if (conflicts.length) {
  answer += "\n\n⚠️ CONFLITS HORAIRES\n\n";
  answer += conflicts.join("\n\n");
  answer += "\n\nJe te conseille de déplacer un de ces événements.";
}

  answer += "\n\n⚡ MES RECOMMANDATIONS\n\n";

  if (schedule.length >= 5) {
    answer += "• Ta journée est chargée. Évite de prévoir trop de travail supplémentaire.\n";
  } else {
    answer += "• Profite de tes disponibilités pour avancer sur tes objectifs.\n";
  }

  if (importantTasks.length) {
    answer += `• Commence par « ${importantTasks[0].title} » lorsque tu es disponible.\n`;
  }

  answer += "• Prévois une session Focus de 25 minutes si tu as du temps.\n";
  answer += "• Pense à prendre des pauses et à préserver ton sommeil.\n";

  answer += "\nCe programme est une suggestion. Aucun événement n'a été ajouté automatiquement.";

  return answer;

  }
    // EMPLOI DU TEMPS

    if (/cours|planning|agenda|emploi du temps|evenement|horaire/.test(q)) {
      const day = getAiDate(q, now);

      const date = localISODate(day);

      const events = (
        q.includes("cours")
  ? validCourses
  : [...school, ...personal]
      )
        .filter(e => e.date === date)
        .sort((a, b) =>
          String(a.time || "").localeCompare(String(b.time || ""))
        );

      const label = day.toLocaleDateString("fr-FR", {
        weekday: "long",
        day: "numeric",
        month: "long"
      });

      if (!events.length) {
        return `📅 ${label}\n\nAucun ${q.includes("cours") ? "cours" : "événement"} enregistré pour cette journée.\n\nVérifie que ton calendrier est bien synchronisé.`;
      }

      return `📅 Ton programme du ${label}\n\n` +
        events.map(e =>
          `• ${e.time || "—"}${e.endTime ? " – " + e.endTime : ""} : ${e.title}`
        ).join("\n") +
        `\n\nTotal : ${events.length} élément(s) prévu(s).`;
    }

    // TÂCHES

    if (/tache|priorite|devoir|a faire/.test(q)) {
      if (!pending.length) {
        return "✅ Tu n'as aucune tâche en attente. Tu es à jour !";
      }

      const priorities = { Haute: 0, Normale: 1, Basse: 2 };

      const sorted = [...pending].sort((a, b) =>
        (priorities[a.priority] ?? 1) -
        (priorities[b.priority] ?? 1)
      );

      return `📋 Tu as ${pending.length} tâche(s) à terminer.\n\n` +
        sorted.map(t =>
          `${t.priority === "Haute" ? "🔴" : "•"} ${t.title} — ${t.priority || "Normale"}`
        ).join("\n") +
        `\n\nJe te conseille de commencer par : ${sorted[0].title}.`;
    }


    // PULSE AI - Analyse financière avancée

if (/depens|achat|finance|argent/.test(q)) {
  const expenses = transactions.filter(t => t.type === "expense");

  if (/plus grosse|plus cher|plus importante/.test(q)) {
    const biggest = [...expenses].sort(
      (a, b) => Number(b.amount) - Number(a.amount)
    )[0];

    return biggest
      ? `💳 Ta plus grosse dépense enregistrée\n\n• ${biggest.title}\n• Montant : ${money(biggest.amount)}\n• Catégorie : ${biggest.category || "Autres"}`
      : "Tu n'as enregistré aucune dépense.";
  }

  if (/categorie|depense le plus/.test(q)) {
    const categories = new Map();

    expenses.forEach(t => {
      const category = t.category || "Autres";
      categories.set(category,
        (categories.get(category) || 0) +
        Math.round(Number(t.amount) * 100)
      );
    });

    const ranking = [...categories.entries()]
      .sort((a, b) => b[1] - a[1]);

    return ranking.length
      ? "📊 Tes dépenses par catégorie\n\n" +
        ranking.map(([name, amount]) =>
          `• ${name} : ${money(amount / 100)}`
        ).join("\n") +
        `\n\nTu dépenses principalement dans la catégorie ${ranking[0][0]}.`
      : "Aucune dépense enregistrée.";
  }

  if (/semaine|aujourd'hui|hier/.test(q)) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);

    if (q.includes("semaine")) {
      start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    } else if (q.includes("hier")) {
      start.setDate(start.getDate() - 1);
    }

    const end = new Date(now);
    end.setHours(23, 59, 59, 999);

    if (q.includes("hier") && !q.includes("semaine")) {
      end.setDate(end.getDate() - 1);
    }

    const selected = expenses.filter(t => {
      const date = new Date(t.date);
      return date >= start && date <= end;
    });

    const total = selected.reduce(
      (sum, t) => sum + Math.round(Number(t.amount) * 100), 0
    ) / 100;

    return `💰 Analyse de tes dépenses\n\n` +
      `• Total : ${money(total)}\n` +
      `• Nombre de dépenses : ${selected.length}\n\n` +
      selected.map(t =>
        `• ${t.title} : ${money(t.amount)}`
      ).join("\n");
  }
}

    // FINANCES

    if (/finance|argent|solde|depense|revenu|budget|euro/.test(q)) {
      const allTime = /total|depuis le debut/.test(q);

      const selected = allTime
        ? transactions
        : transactions.filter(t => {
            const d = new Date(t.date);
            return d.getMonth() === now.getMonth() &&
              d.getFullYear() === now.getFullYear();
          });

      const sum = type => selected
        .filter(t => t.type === type)
        .reduce((a, t) =>
          a + Math.round((Number(t.amount) || 0) * 100), 0
        ) / 100;

      const income = sum("income");
      const expense = sum("expense");
      const balance = income - expense;

      return `💳 Ton bilan financier ${allTime ? "global" : "du mois"}\n\n` +
        `• Revenus : ${money(income)}\n` +
        `• Dépenses : ${money(expense)}\n` +
        `• Solde enregistré : ${money(balance)}\n\n` +
        (balance < 0
          ? "Tes dépenses dépassent tes revenus sur cette période."
          : "Tes dépenses ne dépassent pas tes revenus sur cette période.") +
        "\n\nCes chiffres proviennent uniquement de tes opérations enregistrées dans PULSE.";
    }

    // PRODUCTIVITÉ

    if (/productivite|travail|focus|session|concentration|revision/.test(q)) {
      const monday = mondayOf(now);
      const weekStart = localISODate(monday);

      const sessionDay = s => {
        const d = new Date(s.date);
        return Number.isNaN(d.getTime()) ? "" : localISODate(d);
      };

      const daily = sessions
        .filter(s => sessionDay(s) === today)
        .reduce((a, s) => a + (Number(s.seconds) || 0), 0);

      const weekly = sessions
        .filter(s => {
          const day = sessionDay(s);
          return day >= weekStart && day <= today;
        })
        .reduce((a, s) => a + (Number(s.seconds) || 0), 0);

      const target = (Number(data.focusGoalMinutes) || 120) * 60;
      const progress = Math.round(daily / target * 100);

      return `📊 Ton bilan de productivité\n\n` +
        `• Aujourd'hui : ${formatTime(daily)}\n` +
        `• Cette semaine : ${formatTime(weekly)}\n` +
        `• Sessions enregistrées : ${sessions.length}\n` +
        `• Objectif quotidien : ${progress} %\n\n` +
        (daily >= target
          ? "Bravo ! Ton objectif quotidien est atteint."
          : `Il te reste ${formatTime(target - daily)} pour atteindre ton objectif.`);
    }

    // OBJECTIFS

    if (/objectif|projet/.test(q)) {
      if (!goals.length) {
        return "🎯 Tu n'as pas encore enregistré d'objectif personnel.";
      }

      return `🎯 Tes objectifs personnels\n\n` +
        goals.map(g => `• ${g.title}`).join("\n");
    }

    // NOTES

    if (/note|memo/.test(q)) {
      const notes = data.notes || [];

      return notes.length
        ? `📝 Tes notes enregistrées :\n\n` +
          notes.map(n => `• ${n.title}`).join("\n")
        : "Tu n'as aucune note enregistrée.";
    }

    // BILAN GÉNÉRAL

    if (/bilan|resume|journee|organisation/.test(q)) {
      const courses = school.filter(e => e.date === today);
      const events = personal.filter(e => e.date === today);

      return `⚡ Ton bilan du jour\n\n` +
        `• ${courses.length} cours prévus\n` +
        `• ${events.length} événements personnels\n` +
        `• ${pending.length} tâches en attente\n` +
        `• ${goals.length} objectifs personnels\n\n` +
        "Tu peux me demander plus de détails sur chaque rubrique.";
    }

    if (/^(bonjour|salut|coucou|hello|yo)[\s!?.]*$/.test(q)) {
      return `Salut${data.name ? " " + data.name : ""} ! 👋 Comment puis-je t'aider ?`;
    }

    if (/^(merci|merci beaucoup)[\s!?.]*$/.test(q)) {
      return "Avec plaisir ! Je suis là pour t'aider à mieux t'organiser. ✨";
    }

    return "Je ne sais pas encore répondre à cette demande.\n\nJe suis actuellement un assistant local basé sur des règles.\n\nTu peux me demander :\n\n• Quels sont mes cours demain ?\n• Quelles sont mes tâches ?\n• Quel est mon solde ?\n• Analyse ma productivité.\n• Quels sont mes objectifs ?\n• Fais-moi un bilan de ma journée.";
  }

  let aiActionRunning = false;


// =========================================
// PULSE AI - CARTES D'ACTIONS INTERACTIVES
// =========================================

function showAiActionCard(actions, message, sessionValid) {

  return new Promise(resolve => {

    const card = document.createElement("div");
    card.className = "pulse-agent-card";

    const intro = document.createElement("div");
    intro.className = "pulse-agent-intro";
    intro.textContent =
      typeof message === "string" && message.trim()
        ? message.slice(0, 1500)
        : "Voici les actions que je te propose.";

    const heading = document.createElement("h3");
    heading.textContent = "✦ Proposition de PULSE AI";

    card.append(heading, intro);

    const list = document.createElement("div");
    list.className = "pulse-agent-list";

    actions.forEach(action => {

      const row = document.createElement("div");
      row.className = "pulse-agent-row";

      const icon = document.createElement("div");
      icon.className = "pulse-agent-icon";

      const iconName =
        action.type === "create_event"
          ? "calendar-days"
          : action.type === "create_goal"
            ? "target"
            : "list-todo";

      icon.innerHTML =
        `<i data-lucide="${iconName}"></i>`;

      const content = document.createElement("div");
      content.className = "pulse-agent-content";

      const title = document.createElement("strong");
      title.textContent = action.title;

      const details = document.createElement("small");

      if (action.type === "create_event") {

        details.textContent =
          dateLabel(action.date) +
          " · " +
          action.time +
          " – " +
          action.endTime;

      } else {

        details.textContent =
          (action.type === "create_goal"
            ? "Objectif"
            : "Tâche") +
          " · Priorité " +
          action.priority.toLowerCase();

      }

      content.append(title, details);
      row.append(icon, content);
      list.appendChild(row);

    });

    card.appendChild(list);

    const status = document.createElement("div");
    status.className = "pulse-agent-status";
    status.textContent =
      actions.length +
      " action(s) · En attente de ton autorisation";

    card.appendChild(status);

    const buttons = document.createElement("div");
    buttons.className = "pulse-agent-buttons";

    const approve = document.createElement("button");
    approve.type = "button";
    approve.className = "pulse-agent-approve";
    approve.textContent =
      "✓ Autoriser les actions (" + actions.length + ")";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "pulse-agent-cancel";
    cancel.textContent = "Refuser la proposition";

    let finished = false;
    let watcher = null;

    function finish(accepted) {

      if (finished) return;

      finished = true;

      clearInterval(watcher);

      buttons.remove();

      card.classList.add(
        accepted ? "approved" : "cancelled"
      );

      status.textContent = accepted
        ? "✓ Proposition autorisée"
        : "Proposition annulée";

      resolve(accepted);

    }

    approve.onclick = () => {

      finish(
        sessionValid() && card.isConnected
      );

    };

    cancel.onclick = () => finish(false);

    buttons.append(approve, cancel);
    card.appendChild(buttons);

    messages.appendChild(card);

    if (window.lucide) {
      lucide.createIcons();
    }

    card.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

    watcher = setInterval(() => {

      if (!sessionValid() || !card.isConnected) {

        card.remove();
        finish(false);

      }

    }, 500);

  });

}

  

// =========================================
// PULSE AI - AGENT INTELLIGENT V1
// =========================================

async function handleAiActions(
  answer,
  account,
  chatId
) {

  let proposal = null;

const raw = String(answer).trim();

// Rechercher le JSON même si Groq ajoute du texte

const candidates = [
  raw,
  ...Array.from(
    raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi),
    match => match[1].trim()
  )
];

const firstBrace = raw.indexOf("{");
const lastBrace = raw.lastIndexOf("}");

if (firstBrace !== -1 && lastBrace > firstBrace) {

  candidates.push(
    raw.slice(firstBrace, lastBrace + 1)
  );

}

for (const candidate of candidates) {

  try {

    const parsed = JSON.parse(candidate);

    if (parsed?.type === "pulse_actions") {

      proposal = parsed;

      break;

    }

  } catch {

    // Essayer le candidat suivant

  }

}

if (!proposal) {

  if (raw.includes('"pulse_actions"')) {

    hideAiThinking();

    addMessage(
      "assistant",
      "Je n'ai pas réussi à préparer les actions correctement. Peux-tu réessayer ?"
    );

    return true;

  }

  return false;

}

  if (proposal?.type !== "pulse_actions") {
    return false;
  }

  function sessionValid() {

    return Boolean(
      account &&
      currentUser === account &&
      owner === account &&
      activeChatId === chatId &&
      !syncBlocked
    );

  }

  if (!sessionValid()) return true;

  if (
    !Array.isArray(proposal.actions) ||
    !proposal.actions.length ||
    proposal.actions.length > 10
  ) {

    addMessage(
      "assistant",
      "La proposition d'actions est invalide."
    );

    return true;

  }

  const allowedTypes = [
  "create_task",
  "create_goal",
  "create_event"
];

  const allowedPriorities = [
    "Haute",
    "Normale",
    "Basse"
  ];

  const actions = [];

  for (const action of proposal.actions) {

    if (
      !action ||
      !allowedTypes.includes(action.type) ||
      typeof action.title !== "string" ||
      !action.title.trim() ||
      action.title.length > 150
    ) {

      addMessage(
        "assistant",
        "Une action proposée n'est pas valide."
      );

      return true;

    }


if (action.type === "create_event") {

  const context = getAiPlanningContext();

  const validTime = value =>
    typeof value === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

  const validDate =
    typeof action.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(action.date);

  if (
    !validDate ||
    !validTime(action.time) ||
    !validTime(action.endTime) ||
    action.endTime <= action.time ||
    action.date < context.today ||
    action.date > context.lastDate
  ) {

    addMessage(
      "assistant",
      "Un événement proposé contient une date ou une heure invalide."
    );

    return true;

  }

  const start = new Date(
    action.date + "T" + action.time
  );

  if (
    !Number.isFinite(start.getTime()) ||
    localISODate(start) !== action.date ||
    start.getTime() <= Date.now()
  ) {

    addMessage(
      "assistant",
      "Impossible de créer un événement à cette date."
    );

    return true;

  }

  const event = {

    type: "create_event",

    title: action.title.trim(),

    date: action.date,

    time: action.time,

    endTime: action.endTime

  };

  if (hasAiEventConflict(event, actions)) {

  const toMinutes = value => {
    const [h, m] = value.split(":").map(Number);
    return h * 60 + m;
  };

  const toTime = value =>
    String(Math.floor(value / 60)).padStart(2, "0") +
    ":" +
    String(value % 60).padStart(2, "0");

  const originalStart = toMinutes(event.time);

  const duration =
    toMinutes(event.endTime) - originalStart;

  let bestSlot = null;
  let bestDistance = Infinity;

  for (
    let start = 7 * 60;
    start + duration <= 22 * 60;
    start += 5
  ) {

    const candidate = {
      ...event,
      time: toTime(start),
      endTime: toTime(start + duration)
    };

    const candidateDate = new Date(
      candidate.date + "T" + candidate.time
    );

    if (candidateDate.getTime() <= Date.now()) {
      continue;
    }

    if (hasAiEventConflict(candidate, actions)) {
      continue;
    }

    const distance = Math.abs(start - originalStart);

    if (distance < bestDistance) {
      bestSlot = candidate;
      bestDistance = distance;
    }

  }

  if (!bestSlot) {

    addMessage(
      "assistant",
      "Je n'ai trouvé aucun créneau disponible pour « " +
      event.title +
      " ». Aucun événement n'a été créé."
    );

    return true;

  }

  event.time = bestSlot.time;
  event.endTime = bestSlot.endTime;

  console.log(
    "PULSE AI - Créneau ajusté :",
    event.title,
    event.time,
    event.endTime
  );

}

  actions.push(event);

  continue;

}


    actions.push({

      type: action.type,

      title: action.title.trim(),

      priority: allowedPriorities.includes(
        action.priority
      )
        ? action.priority
        : "Normale"

    });

  }

  const description = actions.map(
    (action, index) => {

      if (action.type === "create_event") {

  return `${index + 1}. Événement : ${action.title}
Date : ${dateLabel(action.date)}
Horaire : ${action.time} - ${action.endTime}`;

}

      const label =
        action.type === "create_task"
          ? "Tâche"
          : "Objectif";

      return `${index + 1}. ${label} : ${action.title}
Priorité : ${action.priority}`;

    }
  ).join("\n\n");

  hideAiThinking();

  const confirmed = await showAiActionCard(

  actions,

  proposal.message,

  sessionValid

);

  if (!sessionValid()) return true;

  if (!confirmed) {

    addMessage(
      "assistant",
      "Action annulée. Aucune donnée modifiée."
    );

    return true;

  }

  // Vérifier une dernière fois les disponibilités

const proposedEvents = actions.filter(
  action => action.type === "create_event"
);

if (proposedEvents.some(event =>

  hasAiEventConflict(event) ||

  new Date(event.date + "T" + event.time)
    .getTime() <= Date.now()

)) {

  addMessage(
    "assistant",
    "Le planning a changé. Aucun élément n'a été créé."
  );

  return true;

}

let taskCount = 0;
let goalCount = 0;
let eventCount = 0;

  for (const action of actions) {

    if (action.type === "create_event") {

  data.events.push({

    id: id(),

    title: action.title,

    date: action.date,

    time: action.time,

    endTime: action.endTime,

    color: "#8b5cf6",

    reminder: "none"

  });

  eventCount++;

}

    if (action.type === "create_task") {

      data.tasks.push({

        id: id(),

        title: action.title,

        priority: action.priority,

        done: false

      });

      taskCount++;

    }

    if (action.type === "create_goal") {

      data.goals.push({

        id: id(),

        title: action.title,

        category: "Personnel",

        deadline: "",

        priority: action.priority,

        progress: 0,

        createdAt: new Date().toISOString()

      });

      goalCount++;

    }

  }

  save();

  addMessage(

    "assistant",

    "**Actions exécutées avec succès !**\n\n" +

    description +

    "\n\n" +

    `• ${taskCount} tâche(s) créée(s)\n` +

    `• ${goalCount} objectif(s) créé(s)\n` +
`• ${eventCount} événement(s) créé(s)\n\n` +

    "Tu peux retrouver ces éléments dans PULSE."

  );

  toast("Actions PULSE AI exécutées.");

  return true;

}


// =========================================
// PULSE AI - INTELLIGENCE DU PLANNING
// =========================================

function getAiPlanningContext() {

  const now = new Date();

  const today = localISODate(now);

  const limit = new Date(now);
  limit.setDate(limit.getDate() + 13);

  const lastDate = localISODate(limit);

  const occupied = [
    ...(data.schoolSchedule || []),
    ...(data.events || [])
  ]
    .filter(event =>
      event.date >= today &&
      event.date <= lastDate &&
      String(event.status || "")
        .toUpperCase() !== "CANCELLED"
    )
    .map(event => ({
      date: event.date,
      start: event.time,
      end: event.endTime
    }))
    .filter(event =>
      event.start && event.end
    );

  return {
    today,
    lastDate,
    currentTime: now.toTimeString().slice(0, 5),
    occupied
  };

}


// =========================================
// PULSE AI - MEMOIRE PERSONNELLE V1
// =========================================

function getAiMemory() {

  if (!Array.isArray(data.aiMemory)) {
    data.aiMemory = [];
  }

  return data.aiMemory;

}

async function handleAiMemory(question) {

  const q = normalize(question);

  const memory = getAiMemory();

  // Consulter la mémoire

  if (
    /^(que sais-tu sur moi|qu'est-ce que tu sais sur moi|qu'est-ce que tu as retenu|affiche ma memoire|montre ma memoire)[\s?!]*$/.test(q)
  ) {

    if (!memory.length) {

      addMessage(
        "assistant",
        "Je n'ai encore aucun souvenir personnel enregistré."
      );

      return true;

    }

    addMessage(
      "assistant",
      "**Voici ce que j'ai retenu sur toi :**\n\n" +
      memory.map(
        (item, index) =>
          `${index + 1}. ${item.text}`
      ).join("\n\n")
    );

    return true;

  }

  // Effacer la mémoire

  if (
    /^(oublie tout|oublie toutes mes preferences|efface ma memoire|supprime ma memoire)[\s!.]*$/.test(q)
  ) {

    const account = currentUser;

    aiActionRunning = true;

    const confirmed = await pulseConfirm({

      title: "Effacer la mémoire de PULSE ?",

      message:
        "Tous les souvenirs personnels enregistrés seront supprimés de la mémoire active.",

      confirmText: "Effacer",

      danger: true

    });

    if (
      currentUser !== account ||
      owner !== account ||
      syncBlocked
    ) return true;

    if (!confirmed) {

      addMessage("assistant", "Suppression annulée.");

      return true;

    }

    data.aiMemory = [];

    save(false);

    addMessage(
      "assistant",
      "Ta mémoire personnelle a été vidée. Tes anciennes conversations restent dans ton historique."
    );

    return true;

  }

  // Enregistrer un souvenir

  const match = question.match(
    /^(?:retiens|souviens[- ]toi|rappelle[- ]toi|memorise|mémorise)\s+(?:que\s+)?(.+)$/i
  );

  if (!match) return false;

  const fact = match[1].trim().slice(0, 300);

  if (!fact) return false;

  if (memory.some(
    item => normalize(item.text) === normalize(fact)
  )) {

    addMessage(
      "assistant",
      "Cette information est déjà présente dans ma mémoire."
    );

    return true;

  }

  if (memory.length >= 50) {

    addMessage(
      "assistant",
      "Ma mémoire est pleine. Tu peux consulter ou effacer tes souvenirs."
    );

    return true;

  }

  const account = currentUser;

  aiActionRunning = true;

  const confirmed = await pulseConfirm({

    title: "Enregistrer ce souvenir ?",

    message:
      fact +
      "\n\nCette information sera sauvegardée et pourra être transmise à Groq lors de tes prochaines demandes.",

    confirmText: "Mémoriser",

    danger: false

  });

  if (
    currentUser !== account ||
    owner !== account ||
    syncBlocked
  ) return true;

  if (!confirmed) {

    addMessage(
      "assistant",
      "Information non enregistrée dans ma mémoire."
    );

    return true;

  }

  getAiMemory().push({

    id: id(),

    text: fact,

    createdAt: new Date().toISOString()

  });

  save(false);

  addMessage(
    "assistant",
    "**✦ Mémoire mise à jour**\n\n" +
    "Je retiendrai cette information :\n\n" +
    fact +
    "\n\nJe pourrai l'utiliser dans nos prochaines conversations."
  );

  return true;

}



// =========================================
// PULSE AI - COMPREHENSION NATURELLE V2
// =========================================

function normalizeAiIntent(question) {

  let q = normalize(question);

  const corrections = [

    // Organisation

    [/\b(orginis|orginise|organis|organize|organisse|organnise|organis moi)\b/g, "organise"],

    [/\b(planifi|planif|planifis|plannifie)\b/g, "planifie"],

    [/\b(journe|journee|journer|journeee)\b/g, "journee"],

    [/\b(demin|deman|deminain|dmain)\b/g, "demain"],

    [/\b(semain|semaine|semene)\b/g, "semaine"],

    [/\b(planing|plannig|planinng)\b/g, "planning"],

    [/\b(creno|creneu|crenau)\b/g, "creneau"],

    // Actions

    [/\b(fai|fait|fe|fais)\b/g, "fais"],

    [/\b(cre|creer|cree|cre moi)\b/g, "cree"],

    [/\b(rajoute|ajout|ajoutte)\b/g, "ajoute"],

    [/\b(prepar|preppare)\b/g, "prepare"],

    // Donnees PULSE

    [/\b(tach|tache|taches|tachs)\b/g, "taches"],

    [/\b(obj|objectif|objectifs|objectife)\b/g, "objectifs"],

    [/\b(evenment|evenemnt|evenement|evenements)\b/g, "evenements"],

    [/\b(revis|reviser|revision|revisions)\b/g, "revisions"],

    [/\b(cour|cours)\b/g, "cours"],

    // Langage SMS

    [/\bc koi\b/g, "quels sont"],

    [/\bg koi\b/g, "qu'est-ce que j'ai"],

    [/\bj ai koi\b/g, "qu'est-ce que j'ai"],

    [/\bpr\b/g, "pour"],

    [/\bmtn\b/g, "maintenant"],

    [/\bauj\b/g, "aujourd'hui"],

    [/\bstp\b/g, "s'il te plait"],

    [/\bkoi\b/g, "quoi"],

    [/\bnan\b/g, "non"]

  ];

  for (const [pattern, replacement] of corrections) {

    q = q.replace(pattern, replacement);

  }

  return q.replace(/\s+/g, " ").trim();

}


function isAiPlanningRequest(question) {

  const q = normalizeAiIntent(question);

  const action =
    /\b(organise|organiser|planifie|planifier|programme|prepare|amenage|cree|ajoute|trouve|fais|gere)\b/.test(q);

  const planning =
    /\b(journee|semaine|planning|agenda|creneau|creneaux|evenement|evenements|emploi du temps|revisions)\b/.test(q);

  return action && planning;

}

function hasAiEventConflict(event, additional = []) {

  const existing = [
    ...(data.schoolSchedule || []),
    ...(data.events || []),
    ...additional
  ];

  return existing.some(item =>

    item.date === event.date &&

    String(item.status || "")
      .toUpperCase() !== "CANCELLED" &&

    item.time < event.endTime &&

    (item.endTime || "23:59") > event.time

  );

}



  // PULSE AI - Indicateur de réflexion

function showAiThinking() {

  hideAiThinking();

  const indicator = document.createElement("div");

  indicator.id = "pulseAiThinking";
  indicator.className = "pulse-ai-thinking";
  indicator.setAttribute("role", "status");

  indicator.innerHTML = `
    <div class="pulse-thinking-orb"></div>

    <div class="pulse-thinking-content">

      <strong>
        PULSE réfléchit
        <span class="pulse-thinking-dots">
          <i>.</i><i>.</i><i>.</i>
        </span>
      </strong>

      <small>Préparation de ta réponse</small>

    </div>
  `;

  messages.appendChild(indicator);

  messages.scrollTop = messages.scrollHeight;

}

function hideAiThinking() {

  document.getElementById("pulseAiThinking")?.remove();

}

// =========================================
// PULSE AI - VISION
// =========================================

let pulseAiPendingImage = null;
let pulseAiImageOwner = null;
let pulseAiImageLoading = false;
let pulseAiImageVersion = 0;

const visionAttach = document.getElementById("pulseAiAttach");
const visionInput = document.getElementById("pulseAiImageInput");
const visionPreview = document.getElementById("pulseAiImagePreview");
const visionPhoto = document.getElementById("pulseAiPreviewImage");
const visionRemove = document.getElementById("pulseAiRemoveImage");

function clearPulseAiImage() {

  pulseAiImageVersion++;
  pulseAiPendingImage = null;
  pulseAiImageOwner = null;
  pulseAiImageLoading = false;

  visionInput.value = "";
  visionPhoto.removeAttribute("src");
  visionPreview.hidden = true;
  visionAttach.disabled = false;

}

visionAttach.addEventListener("click", () => {

  if (!currentUser || syncBlocked || pulseAiImageLoading) return;

  visionInput.click();

});

visionRemove.addEventListener("click", clearPulseAiImage);

visionInput.addEventListener("change", async () => {

  const file = visionInput.files?.[0];

  if (!file || !currentUser || syncBlocked) return;

  clearPulseAiImage();

  const imageOwner = currentUser;
  const version = pulseAiImageVersion;

  if (!file.type.startsWith("image/")) {
    toast("Sélectionne une image valide.");
    return;
  }

  if (file.size > 20000000) {
    toast("Cette photo est trop volumineuse.");
    return;
  }

  pulseAiImageLoading = true;
  visionAttach.disabled = true;

  const url = URL.createObjectURL(file);

  try {

    const photo = new Image();

    await new Promise((resolve, reject) => {
      photo.onload = resolve;
      photo.onerror = reject;
      photo.src = url;
    });

    const ratio = Math.min(
      1,
      1600 / Math.max(photo.width, photo.height)
    );

    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1, Math.round(photo.width * ratio));
    canvas.height = Math.max(1, Math.round(photo.height * ratio));

    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.drawImage(
      photo,
      0,
      0,
      canvas.width,
      canvas.height
    );

    const compressed = canvas.toDataURL("image/jpeg", 0.85);

    if (compressed.length > 4000000) {
      throw new Error("Image trop volumineuse");
    }

    if (
      currentUser !== imageOwner ||
      syncBlocked ||
      version !== pulseAiImageVersion
    ) return;

    pulseAiPendingImage = compressed;
    pulseAiImageOwner = imageOwner;

    visionPhoto.src = compressed;
    visionPreview.hidden = false;

  } catch (error) {

    if (version === pulseAiImageVersion) {
      clearPulseAiImage();
      toast("Impossible de lire cette photo.");
    }

  } finally {

    URL.revokeObjectURL(url);

    if (version === pulseAiImageVersion) {
      pulseAiImageLoading = false;
      visionAttach.disabled = false;
    }

  }

});

// PULSE AI - Envoi Vision

async function sendPulseVision(question, image) {

  const visionOwner = currentUser;

  aiActionRunning = true;

  clearPulseAiImage();
  input.value = "";

  try {

    addMessage("user", question);

const photoMessage = messages.lastElementChild;

if (photoMessage) {

  const photo = document.createElement("img");

  photo.src = image;
  photo.className = "pulse-ai-chat-photo";
  photo.alt = "Photo jointe";

  photo.addEventListener("click", () => {

    const dialog = document.createElement("dialog");
    dialog.className = "pulse-ai-photo-dialog";

    const fullPhoto = document.createElement("img");
    fullPhoto.src = image;
    fullPhoto.alt = "Photo agrandie";

    dialog.appendChild(fullPhoto);

    dialog.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());

    document.body.appendChild(dialog);
    dialog.showModal();

  });

  photoMessage.prepend(photo);

}

    const visionChatId = activeChatId;

    showAiThinking();

    const { data: result, error } =
      await supabaseClient.functions.invoke(
        "pulse-ai",
        {
          body: {
            message: question,
            image: image
          }
        }
      );

    if (
      currentUser !== visionOwner ||
      syncBlocked ||
      activeChatId !== visionChatId
    ) return;

    hideAiThinking();

    if (error || !result?.success || !result?.answer) {

      addMessage(
        "assistant",
        "Impossible d'analyser cette photo. Réessaie dans quelques instants."
      );

      return;

    }

    addMessage(
      "assistant",
      result.answer,
      "groq"
    );

  } catch (error) {

    console.warn("PULSE AI Vision :", error);

    if (currentUser === visionOwner && !syncBlocked) {

      addMessage(
        "assistant",
        "Une erreur est survenue pendant l'analyse de la photo."
      );

    }

  } finally {

    hideAiThinking();
    aiActionRunning = false;

  }

}

async function sendMessage(text) {

  if (pulseAiImageLoading) {
    toast("La photo est en cours de préparation.");
    return;
  }

  const attachedImage =
    pulseAiImageOwner === currentUser && owner === currentUser
      ? pulseAiPendingImage
      : null;

  const question =
    String(text).trim().slice(0, 500) ||
    (attachedImage ? "Analyse cette image." : "");

  if (!question || !currentUser || syncBlocked) return;
  if (typingTimer !== null || aiActionRunning) return;

  if (owner !== currentUser) resetChat();

if (attachedImage) {

  await sendPulseVision(question, attachedImage);
  return;

}

addMessage("user", question);
  input.value = "";

  const actionOwner = currentUser;

  try {

    // PULSE AI - Memoire personnelle

if (await handleAiMemory(question)) {
  return;
}


    // PULSE AI - Création de notes et objectifs

const noteMatch = question.match(
  /^(?:ajoute|cree|crée|enregistre)\s+(?:une\s+)?note\s+(.+?)\s*:\s*(.+)$/i
);

const goalMatch = question.match(
  /^(?:ajoute|cree|crée|enregistre)\s+(?:un\s+)?objectif\s*:?\s+(.+)$/i
);

if (noteMatch || goalMatch) {
  const isNote = Boolean(noteMatch);
  const title = (isNote ? noteMatch[1] : goalMatch[1]).trim();
  const content = isNote ? noteMatch[2].trim() : "";

  if (!title || (isNote && !content)) {
    addMessage("assistant", "Il manque une information.");
    return;
  }

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: isNote ? "Créer cette note ?" : "Créer cet objectif ?",
    message: isNote ? `${title}\n\n${content}` : title,
    confirmText: "Créer",
    danger: false
  });

  if (currentUser !== actionOwner ||
      owner !== actionOwner || syncBlocked) return;

  if (!confirmed) {
    addMessage("assistant", "Création annulée.");
    return;
  }

  if (isNote) {
    data.notes.push({
      id: id(),
      title,
      content,
      date: new Date().toISOString()
    });

    aiContext.topic = "notes";
  } else {
    data.goals.push({
      id: id(),
      title
    });

    aiContext.topic = "objectifs";
  }

  save();

  addMessage("assistant",
    isNote
      ? `📝 Note enregistrée !\n\n• Titre : ${title}\n• Contenu : ${content}\n\nRetrouve-la dans tes notes.`
      : `🎯 Nouvel objectif enregistré !\n\n• ${title}\n\nRetrouve-le dans tes objectifs.`
  );

  return;
}


    // PULSE AI - Création de transactions

const financeMatch = question.match(
  /^(?:ajoute|ajouter|enregistre|enregistrer|cree|crée)\s+(?:une?\s+)?(d[ée]pense|revenu)\s+de\s+(\d+(?:[,.]\d{1,2})?)\s*(?:€|euros?)?\s+pour\s+(.+)$/i
);

if (financeMatch) {
  const type = normalize(financeMatch[1]) === "depense"
    ? "expense" : "income";

  const amount = Number(financeMatch[2].replace(",", "."));
  const title = financeMatch[3].trim();

  if (!Number.isFinite(amount) || amount <= 0 || !title) {
    addMessage("assistant", "Vérifie le montant et le nom de la transaction.");
    return;
  }

  let category = "Autres";

const name = normalize(title);

const rules = [
  ["Abonnements", /netflix|spotify|discord|disney|deezer|abonnement|chatgpt/],
  ["Alimentation", /mcdonald|burger|kfc|restaurant|pizza|carrefour|courses/],
  ["Transport", /essence|uber|taxi|train|bus|sncf|parking/],
  ["Shopping", /zara|nike|adidas|amazon|vetement|vinted/],
  ["Loisirs", /fortnite|steam|cinema|playstation|xbox|concert/],
  ["Santé", /pharmacie|medecin|dentiste/],
  ["Salaire", /salaire|paie|remuneration/],
  ["Cadeaux", /cadeau|anniversaire|noel/]
];

const detected = rules.find(rule => rule[1].test(name));

const availableCategories = [
  ...document.querySelectorAll("#financeCategory option")
].map(option => option.value);

if (detected) {
  category = availableCategories.find(value =>
    normalize(value) === normalize(detected[0])
  ) || "Autres";
}
  const label = type === "expense" ? "Dépense" : "Revenu";

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: "Enregistrer cette transaction ?",
    message: `${label} : ${title} — ${money(amount)}\nCatégorie : ${category}`,
    confirmText: "Enregistrer",
    danger: false
  });

  if (currentUser !== actionOwner ||
      owner !== actionOwner || syncBlocked) return;

  if (!confirmed) {
    addMessage("assistant", "Transaction annulée.");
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

  aiContext.topic = "finances";

  save();

  addMessage("assistant",
    `✅ ${label} enregistrée dans PULSE !\n\n` +
    `• Nom : ${title}\n` +
    `• Montant : ${money(amount)}\n` +
    `• Catégorie : ${category}\n\n` +
    "Tu peux retrouver cette transaction dans tes finances."
  );

  return;
}

    // PULSE AI - Déplacer un événement

const moveMatch = question.match(
  /^(?:deplace|déplace|reporte|décale|decale)\s+(?:l['’]événement\s+|le\s+)?(.+?)\s+(aujourd'hui|demain|après-demain|apres-demain)\s+[àa]\s+(\d{1,2})(?:\s*[h:]\s*(\d{0,2}))?$/i
);

if (moveMatch) {
  const matches = data.events.filter(e =>
    normalize(e.title).trim() === normalize(moveMatch[1]).trim() &&
    e.source !== "ecoledirecte" &&
    !String(e.id).startsWith("ecoledirecte-")
  );

  if (matches.length !== 1) {
  const available = data.events.filter(e =>
    e.source !== "ecoledirecte" &&
    !String(e.id).startsWith("ecoledirecte-")
  );

  addMessage("assistant",
    (matches.length > 1
      ? "Plusieurs événements portent ce nom."
      : "Je ne trouve pas cet événement.") +
    "\n\nTes événements personnels :\n\n" +
    (available.map(e =>
      `• ${e.title} — ${dateLabel(e.date)} à ${e.time}`
    ).join("\n") || "Aucun événement enregistré.")
  );

  return;
}

  const item = matches[0];
  const day = new Date();
  const dayText = normalize(moveMatch[2]);

  if (dayText === "demain") day.setDate(day.getDate() + 1);
  if (dayText === "apres-demain") day.setDate(day.getDate() + 2);

  const h = Number(moveMatch[3]);
  const m = Number(moveMatch[4] || 0);

  if (h > 23 || m > 59) {
    addMessage("assistant", "Cette heure est invalide.");
    return;
  }

  day.setHours(h, m, 0, 0);

  if (day.getTime() <= Date.now()) {
    addMessage("assistant", "Choisis une heure à venir.");
    return;
  }

  const toMinutes = t => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  };

  const duration = item.endTime && item.time
    ? Math.max(1, toMinutes(item.endTime) - toMinutes(item.time))
    : 60;

  const start = h * 60 + m;
  const end = start + duration;

  if (end > 1439) {
    addMessage("assistant", "L'événement dépasserait minuit.");
    return;
  }

  const clock = n =>
    String(Math.floor(n / 60)).padStart(2, "0") + ":" +
    String(n % 60).padStart(2, "0");

  const date = localISODate(day);
  const time = clock(start);
  const endTime = clock(end);
  const itemId = item.id;

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: "PULSE AI — Déplacer un événement",
    message: `Déplacer « ${item.title} » au ${dateLabel(date)}, de ${time} à ${endTime} ?`,
    confirmText: "Déplacer",
    danger: false
  });

  if (currentUser !== actionOwner ||
      owner !== actionOwner || syncBlocked) return;

  if (!confirmed) {
    addMessage("assistant", "Déplacement annulé.");
    return;
  }

  const target = data.events.find(e => e.id === itemId);

  if (!target) {
    addMessage("assistant", "Cet événement n'existe plus.");
    return;
  }

  Object.assign(target, { date, time, endTime });

  if (editingEventId === itemId) resetEventForm();

  save();

  addMessage("assistant",
    `✅ Événement déplacé !\n\n` +
    `• ${target.title}\n` +
    `• ${dateLabel(date)}\n` +
    `• ${time} – ${endTime}`
  );

  return;
}




// PULSE AI - Modification intelligente

const editMatch = question.match(
  /^(?:modifie|renomme|change)\s+(?:(?:la|le|ma|mon)\s+|l['’])?(t[âa]che|[ée]v[ée]nement)\s+(.+?)\s+(?:en|par)\s+(.+)$/i
);

if (editMatch) {
  const collection = normalize(editMatch[1]) === "tache"
    ? "tasks" : "events";

  const oldTitle = normalize(editMatch[2]).trim();
  const newTitle = editMatch[3].trim();

  const matches = data[collection].filter(item =>
    normalize(item.title).trim() === oldTitle &&
    item.source !== "ecoledirecte" &&
    !String(item.id).startsWith("ecoledirecte-")
  );

  if (matches.length !== 1) {
    addMessage("assistant", matches.length
      ? "Plusieurs éléments portent ce nom. Modifie-les depuis leur rubrique."
      : "Je n'ai pas trouvé cet élément. Vérifie son nom exact.");
    return;
  }

  const item = matches[0];
  const itemId = item.id;

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: "PULSE AI — Modification",
    message: `Renommer « ${item.title} » en « ${newTitle} » ?`,
    confirmText: "Modifier",
    danger: false
  });

  if (currentUser !== actionOwner ||
      owner !== actionOwner || syncBlocked) return;

  if (!confirmed) {
    addMessage("assistant", "Modification annulée.");
    return;
  }

  const target = data[collection].find(e => e.id === itemId);

  if (!target || target.title !== item.title) {
    addMessage("assistant", "Cet élément a changé ou n'existe plus.");
    return;
  }

  target.title = newTitle;

  if (collection === "events" && editingEventId === itemId) {
    resetEventForm();
  }

  save();

  addMessage("assistant",
    `✅ Modification effectuée !\n\nNouveau nom : ${newTitle}`
  );

  return;
}

// PULSE AI - Terminer une tâche

const completeMatch = question.match(
  /^(?:termine|valide|marque comme termin[ée]e?)\s+(?:la\s+)?t[âa]che\s+(.+)$/i
);

if (completeMatch) {
  const matches = data.tasks.filter(t =>
    normalize(t.title).trim() === normalize(completeMatch[1]).trim()
    && !t.done
  );

  if (matches.length !== 1) {
    addMessage("assistant",
      "Je ne trouve pas de tâche en attente unique avec ce nom.");
    return;
  }

  const task = matches[0];

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: "PULSE AI — Terminer une tâche",
    message: `Marquer « ${task.title} » comme terminée ?`,
    confirmText: "Terminer",
    danger: false
  });

  if (currentUser !== actionOwner ||
      owner !== actionOwner || syncBlocked) return;

  if (!confirmed) {
    addMessage("assistant", "Action annulée.");
    return;
  }

  const target = data.tasks.find(t => t.id === task.id);

  if (!target) {
    addMessage("assistant", "Cette tâche n'existe plus.");
    return;
  }

  target.done = true;
  save();

  addMessage("assistant",
    `✅ Bravo ! La tâche « ${target.title} » est terminée.`
  );

  return;
}


// PULSE AI - Suppression intelligente

const deleteMatch = question.match(
  /^(?:supprime|supprimer|efface|effacer|enleve|enlève|retire)\s+(?:(?:la|le|une|un|mon|ma)\s+|l['’])?(t[âa]che|[ée]v[ée]nement|rendez-vous)\s*(.*)$/i
);

if (deleteMatch) {
  const type = normalize(deleteMatch[1]);

  const collection = type === "tache"
    ? "tasks"
    : "events";

  let search = normalize(deleteMatch[2]).trim();

  let targetDate = null;

  if (collection === "events") {
    const day = new Date();

    if (/apres[- ]demain$/.test(search)) {
      day.setDate(day.getDate() + 2);
      targetDate = localISODate(day);
    } else if (/demain$/.test(search)) {
      day.setDate(day.getDate() + 1);
      targetDate = localISODate(day);
    } else if (/aujourd'hui$/.test(search)) {
      targetDate = localISODate(day);
    }

    if (targetDate) {
      search = search.replace(
        /(?:\s+de\s+|\s+d'|\s+|^)(apres[- ]demain|demain|aujourd'hui)$/,
        ""
      ).trim();
    }
  }

  search = search.replace(/^[:\s]+/, "");

  if (!search && type === "rendez-vous") {
    search = "rendez-vous";
  }

  if (!search) {
    addMessage(
      "assistant",
      "Indique le nom exact de l'élément à supprimer."
    );
    return;
  }

  const available = (data[collection] || []).filter(item =>
    (collection === "tasks" ||
      (
        item.source !== "ecoledirecte" &&
        !String(item.id).startsWith("ecoledirecte-")
      )
    ) &&
    (!targetDate || item.date === targetDate)
  );

  const exact = available.filter(item =>
    normalize(item.title).trim() === search
  );

  const matches = exact.length
    ? exact
    : available.filter(item =>
        normalize(item.title).includes(search)
      );

  if (!matches.length) {
    addMessage(
      "assistant",
      "Je n'ai trouvé aucun élément correspondant à ta demande."
    );
    return;
  }

  if (matches.length > 1) {
    addMessage(
      "assistant",
      "J'ai trouvé plusieurs éléments correspondants :\n\n" +
      matches.map(item =>
        `• ${item.title}${item.date ? " — " + dateLabel(item.date) : ""}${item.time ? " à " + item.time : ""}`
      ).join("\n") +
      "\n\nSupprime l'élément voulu depuis sa rubrique pour éviter toute erreur."
    );
    return;
  }

  const item = matches[0];
  const itemId = item.id;

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: "PULSE AI — Confirmation",
    message: `Supprimer définitivement « ${item.title} »${item.date ? " du " + dateLabel(item.date) : ""}${item.time ? " à " + item.time : ""} ?`,
    confirmText: "Supprimer",
    danger: true
  });

  if (
    currentUser !== actionOwner ||
    owner !== actionOwner ||
    syncBlocked
  ) return;

  if (!confirmed) {
    addMessage(
      "assistant",
      "Suppression annulée. Aucune donnée modifiée."
    );
    return;
  }

  if (!data[collection].some(element => element.id === itemId)) {
    addMessage("assistant", "Cet élément n'existe plus.");
    return;
  }

  data[collection] = data[collection].filter(
    element => element.id !== itemId
  );

  if (
    collection === "events" &&
    editingEventId === itemId
  ) {
    resetEventForm();
  }

  save();

  addMessage(
    "assistant",
    `✅ Suppression effectuée !\n\n` +
    `« ${item.title} » a été retiré de ton espace PULSE.`
  );

  return;
}

const eventMatch = question.match(
  /^(?:ajoute|ajouter|crée|créer|cree|creer)\s+(?:un\s+|une\s+)?(?:événement\s+|evenement\s+)?(.+?)\s+(aujourd'hui|après-demain|apres-demain|demain)\s+[àa]\s+(\d{1,2})(?:\s*[h:]\s*(\d{0,2}))?$/i
);

if (eventMatch && !/^(?:ajoute|ajouter|cree|creer)\s+(?:un\s+|une\s+)?(?:tache|note|objectif|depense|revenu)\b/.test(normalize(question))) {
  let title = eventMatch[1].trim();

  title = title.charAt(0).toUpperCase() + title.slice(1);

  const day = new Date();
  const dayText = normalize(eventMatch[2]);

  if (dayText === "demain") {
    day.setDate(day.getDate() + 1);
  } else if (dayText === "apres-demain") {
    day.setDate(day.getDate() + 2);
  }

  const hours = Number(eventMatch[3]);
  const minutes = Number(eventMatch[4] || 0);

  if (hours > 23 || minutes > 59) {
    addMessage("assistant", "L'heure indiquée n'est pas valide.");
    return;
  }

  day.setHours(hours, minutes, 0, 0);

  if (day.getTime() <= Date.now()) {
    addMessage("assistant", "Choisis une date et une heure à venir.");
    return;
  }

  const date = localISODate(day);

  const formatClock = total =>
    String(Math.floor(total / 60)).padStart(2, "0") +
    ":" +
    String(total % 60).padStart(2, "0");

  const startMinutes = hours * 60 + minutes;
  const endMinutes = Math.min(startMinutes + 60, 1439);

  if (endMinutes <= startMinutes) {
    addMessage("assistant", "Choisis une heure de début plus tôt.");
    return;
  }

  const time = formatClock(startMinutes);
  const endTime = formatClock(endMinutes);

  aiActionRunning = true;

  const confirmed = await pulseConfirm({
    title: "PULSE AI — Nouvel événement",
    message: `${title} — ${dateLabel(date)}, de ${time} à ${endTime}. Confirmer la création ?`,
    confirmText: "Créer l'événement",
    danger: false
  });

  if (
    currentUser !== actionOwner ||
    owner !== actionOwner ||
    syncBlocked
  ) return;

  if (!confirmed) {
    addMessage("assistant", "Création annulée. Aucune donnée modifiée.");
    return;
  }

  data.events.push({
    id: id(),
    title,
    date,
    time,
    endTime,
    color: "#469bff",
    reminder: "none"
  });

  save();

  aiContext.topic = "planning";

  addMessage(
    "assistant",
    `✅ Événement ajouté !\n\n` +
    `• Nom : ${title}\n` +
    `• Date : ${dateLabel(date)}\n` +
    `• Début : ${time}\n` +
    `• Fin : ${endTime}\n\n` +
    `Tu peux le retrouver dans ton emploi du temps.`
  );

  return;
}

    const taskMatch = question.match(
      /^(?:ajoute|ajouter|crée|créer|cree|creer)\s+(?:une\s+)?t[âa]che\s*(?:pour\s+|:\s*)?(.+)$/i
    );

    if (taskMatch) {
      let title = taskMatch[1].trim();
      let priority = "Normale";

      if (/priorit[ée]\s+haute|urgent[e]?$/i.test(title)) {
        priority = "Haute";
      } else if (/priorit[ée]\s+basse/i.test(title)) {
        priority = "Basse";
      }

      title = title
        .replace(/priorit[ée]\s+(haute|normale|basse)/gi, "")
        .replace(/\s+urgent[e]?$/i, "")
        .trim();

      if (!title) {
        addMessage("assistant", "Quel nom veux-tu donner à cette tâche ?");
        return;
      }

      title = title.charAt(0).toUpperCase() + title.slice(1);

      aiActionRunning = true;

      const confirmed = await pulseConfirm({
        title: "PULSE AI — Nouvelle tâche",
        message: `Créer la tâche « ${title} » avec une priorité ${priority.toLowerCase()} ?`,
        confirmText: "Créer la tâche",
        danger: false
      });

      if (
        currentUser !== actionOwner ||
        owner !== actionOwner ||
        syncBlocked
      ) return;

      if (!confirmed) {
        addMessage("assistant", "Action annulée. Aucune donnée modifiée.");
        return;
      }

      data.tasks.push({
        id: id(),
        title: title,
        priority: priority,
        done: false
      });

      save();

      aiContext.topic = "taches";

      addMessage(
        "assistant",
        `✅ Tâche ajoutée !\n\n` +
        `• Nom : ${title}\n` +
        `• Priorité : ${priority}\n` +
        `• Statut : À faire\n\n` +
        `Tu peux la retrouver dans la rubrique Tâches.`
      );

      return;
    }

    
// PULSE AI 2.0 - Moteur hybride

const understoodQuestion =
  normalizeAiIntent(question);

const localAnswer =
  getAnswer(understoodQuestion);

const agentRequest =

  /\b(ajoute|cree|prepare|organise|genere|fais)\b/
    .test(understoodQuestion)

  &&

  /\b(taches|objectifs)\b/
    .test(understoodQuestion);

    // PULSE AI - Priorité à la mémoire personnelle

const memoryRequest =
  /\b(prefere|preferes|preference|preferences|habitude|habitudes|souvenir|souviens|retenu|aime|aimes)\b/
    .test(understoodQuestion);

// PULSE AI 3.0 - Routage intelligent

const personalDataRequest =
  /\b(mon|ma|mes|j'ai|je dois|me reste)\b/
    .test(understoodQuestion);

const generalRequest =
  /\b(explique|explik|xplique|comment|pourquoi|definition|conseils|apprendre|redige|ecris)\b/
    .test(understoodQuestion);

const personalDataTopic =
  /\b(cours|planning|agenda|taches|objectifs|notes|solde|budget|depenses|revenus|productivite|sessions|evenements|devoirs)\b/
    .test(understoodQuestion);

const localFollowUp =
  Boolean(aiContext.topic) &&
  /^(et demain|et hier|et aujourd'hui|et apres-demain)[\s?!]*$/
    .test(understoodQuestion);

const localDataRequest =
  (personalDataRequest && personalDataTopic) ||
  localFollowUp;

const needsAI =
  generalRequest ||
  memoryRequest ||
  agentRequest ||
  isAiPlanningRequest(question) ||
  !localDataRequest ||
  localAnswer.startsWith(
    "Je ne sais pas encore répondre à cette demande."
  );

if (!needsAI) {

  addMessage("assistant", localAnswer);

} else {

  aiActionRunning = true;

  showAiThinking();

  const requestChatId = activeChatId;

  // PULSE AI - Mémoire conversationnelle

const currentChat = (data.aiConversations || [])
  .find(chat => chat.id === requestChatId);

const chatMessages = currentChat?.messages || [];

const history = [];

for (let i = 1; i < chatMessages.length - 1; i++) {

  const previous = chatMessages[i - 1];
  const answer = chatMessages[i];

  if (
    previous.role === "user" &&
    answer.role === "assistant" &&
    answer.source === "groq"
  ) {

    history.push({
      role: "user",
      content: String(previous.text).slice(0, 2000)
    });

    history.push({
      role: "assistant",
      content: String(answer.text).slice(0, 2000)
    });

  }

}

const recentHistory = history.slice(-12);

  try {

    const { data: result, error } =
      await supabaseClient.functions.invoke(
        "pulse-ai",
        {
          body: {
  message: question,
  history: recentHistory,

  memory: getAiMemory()
  .slice(-50)
  .map(item => item.text),

  planning: isAiPlanningRequest(question)
    ? getAiPlanningContext()
    : null
}
        }
      );

    if (
      currentUser !== actionOwner ||
      owner !== actionOwner ||
      activeChatId !== requestChatId ||
      syncBlocked
    ) return;

    if (error) throw error;

    if (!result?.success || !result?.answer) {
      throw new Error(
        result?.error || "Réponse indisponible."
      );
    }

    hideAiThinking();

const actionHandled = await handleAiActions(
  result.answer,
  actionOwner,
  requestChatId
);

if (!actionHandled) {

  addMessage(
    "assistant",
    result.answer,
    "groq"
  );

}

  } catch (error) {

    console.error("PULSE AI 2.0 :", error);

    hideAiThinking();

    if (
      currentUser === actionOwner &&
      owner === actionOwner &&
      activeChatId === requestChatId &&
      !syncBlocked
    ) {

      addMessage(
        "assistant",
        "Mon moteur intelligent est temporairement indisponible. Réessaie dans quelques instants."
      );

    }

  }

}


  } catch (error) {
    console.error("PULSE AI :", error);

    if (currentUser === actionOwner && owner === actionOwner) {
      addMessage(
        "assistant",
        "Impossible de terminer cette demande."
      );
    }

  } finally {
    aiActionRunning = false;
    hideAiThinking();
  }
}

  document.getElementById("pulseAiNewChat")
  ?.addEventListener("click", resetChat);
  
  form.addEventListener("submit", event => {
  event.preventDefault();

  if (typingTimer !== null) {
    stopTyping();
    return;
  }

  sendMessage(input.value);
});

  document.querySelectorAll("[data-ai-prompt]").forEach(button => {
    button.addEventListener("click", () => {
      if (pulseAiPendingImage || pulseAiImageLoading) {
  toast("Envoie ou retire ta photo avant d'utiliser une suggestion.");
  return;
}

sendMessage(button.dataset.aiPrompt);
    });
  });

  const observer = new MutationObserver(() => {
    if (page.classList.contains("active")) {
      if (owner !== currentUser || !messages.children.length) {
        resetChat();
      }
    }
  });

  observer.observe(page, {
    attributes: true,
    attributeFilter: ["class"]
  });

  const appShell = document.getElementById("appShell");

  if (appShell) {
    const authObserver = new MutationObserver(() => {
      if (!currentUser || appShell.style.display === "none") {
        messages.replaceChildren();
        input.value = "";
        owner = null;
activeChatId = null;
restoringChat = false;
historyDialog.close();
historyDialog.replaceChildren();
stopTyping();

aiContext = {
  topic: null,
  question: ""
};
      } else if (owner !== currentUser) {
        resetChat();
      }
    });

    authObserver.observe(appShell, {
      attributes: true,
      attributeFilter: ["style", "hidden", "class"]
    });
  }

})();

// PULSE MOTION - ANIMATED COUNTERS

function animatePulseCounter(element) {
  const target = Number(element.textContent.trim());

  if (!Number.isFinite(target) || target <= 0) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const original = element.textContent;
  const start = performance.now();

  function frame(now) {
    if (element.textContent !== original) return;

    const progress = Math.min((now - start) / 650, 1);
    const eased = 1 - Math.pow(1 - progress, 3);

    element.style.setProperty(
      "--counter-value",
      Math.round(target * eased)
    );

    if (progress < 1) {
      requestAnimationFrame(frame);
    } else {
      element.classList.remove("pulse-counting");
    }
  }

  element.classList.add("pulse-counting");
  element.style.setProperty("--counter-value", 0);
  requestAnimationFrame(frame);
}

document.addEventListener("click", () => {
  requestAnimationFrame(() => {
    document.querySelectorAll(
      "#page-dashboard.active #dashGoals, " +
      "#page-dashboard.active .day-stat strong"
    ).forEach(element => {
      if (!element.classList.contains("pulse-counting")) {
        animatePulseCounter(element);
      }
    });
  });
});


 
// =========================================
// PULSE AI - VOICE RECORDER V3
// =========================================

(() => {

  const mic = document.getElementById("pulseAiMic");
  const input = document.getElementById("pulseAiInput");
  const form = document.getElementById("pulseAiForm");
  const panel = document.getElementById("pulseVoicePanel");
  const cancel = document.getElementById("pulseVoiceCancel");
  const confirm = document.getElementById("pulseVoiceConfirm");
  const canvas = document.getElementById("pulseVoiceWave");
  const timer = document.getElementById("pulseVoiceTimer");
  const status = document.getElementById("pulseVoiceStatus");
  const page = document.getElementById("page-ai");

  if (!mic || !input || !form || !panel ||
      !cancel || !confirm || !canvas ||
      !timer || !status || !page) return;

  const ctx = canvas.getContext("2d");

  let active = null;

  function releaseAudio(s) {

    clearInterval(s.clock);
    cancelAnimationFrame(s.animation);

    if (s.stream) {
      s.stream.getTracks().forEach(track => track.stop());
    }

    if (s.audioContext) {
      s.audioContext.close().catch(() => {});
    }

  }

  function reset(s) {

    releaseAudio(s);

    if (active !== s) return;

    active = null;

    panel.classList.remove("transcribing");

panel.hidden = true;
form.hidden = false;

form.classList.remove("voice-return");

requestAnimationFrame(() => {
  form.classList.add("voice-return");
});

    mic.disabled = false;
    mic.classList.remove("listening");
    mic.setAttribute("aria-pressed", "false");

    confirm.disabled = false;
    cancel.disabled = false;

    timer.textContent = "00:00";
    status.textContent = "Enregistrement";

    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

  }

  function cancelRecording() {

    const s = active;

    if (!s) return;

    s.cancelled = true;

    if (s.recorder &&
        s.recorder.state !== "inactive") {

      try {
        s.recorder.stop();
      } catch (error) {
        console.error(error);
      }

    }

    reset(s);

  }

  function drawWave(s) {

    if (active !== s || s.cancelled ||
        s.phase !== "recording" || !ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    ctx.clearRect(0, 0, width, height);

    let volume = 0;

    if (s.analyser) {

      s.analyser.getByteTimeDomainData(s.samples);

      let sum = 0;

      for (let i = 0; i < s.samples.length; i++) {

        const value = (s.samples[i] - 128) / 128;

        sum += value * value;

      }

      volume = Math.sqrt(sum / s.samples.length);

    }

    s.levels.push(volume);

    if (s.levels.length > 48) {
      s.levels.shift();
    }

    const bars = 48;
    const step = width / bars;

    ctx.fillStyle = "#a78bfa";

    for (let i = 0; i < bars; i++) {

      const level = s.levels[i] || 0;

      const barHeight = Math.min(
        height - 4,
        5 + level * height * 5
      );

      const x = i * step + step * 0.25;
      const y = (height - barHeight) / 2;

      ctx.fillRect(
        x,
        y,
        step * 0.5,
        barHeight
      );

    }

    s.animation = requestAnimationFrame(
      () => drawWave(s)
    );

  }

  function finishRecording() {

    const s = active;

    if (!s || s.phase !== "recording") return;

    s.phase = "transcribing";

    clearInterval(s.clock);
    cancelAnimationFrame(s.animation);

    confirm.disabled = true;

    status.textContent = "Transcription...";
panel.classList.add("transcribing");

if (navigator.vibrate) {
  navigator.vibrate(15);
}

    try {

      s.recorder.stop();

    } catch (error) {

      console.error(error);
      reset(s);
      toast("Impossible de terminer l'enregistrement.");

    }

  }

  async function transcribe(s) {

    releaseAudio(s);

    if (active !== s || s.cancelled) return;

    try {

      if (currentUser?.id !== s.userId ||
          syncBlocked) {
        throw new Error("Session expirée.");
      }

      const mime =
        s.recorder.mimeType ||
        s.chunks[0]?.type ||
        "";

      const blob = new Blob(s.chunks, {
        type: mime
      });

      if (!blob.size) {
        throw new Error("Enregistrement vide.");
      }

      if (blob.size > 10 * 1024 * 1024) {
        throw new Error("Enregistrement trop volumineux.");
      }

      let extension = "webm";

      if (mime.includes("mp4")) {
        extension = "m4a";
      } else if (mime.includes("ogg")) {
        extension = "ogg";
      } else if (mime.includes("wav")) {
        extension = "wav";
      }

      const body = new FormData();

      body.append(
        "audio",
        blob,
        "pulse-voice." + extension
      );

      const { data: result, error } =
        await supabaseClient.functions.invoke(
          "pulse-voice",
          { body }
        );

      if (active !== s || s.cancelled ||
          currentUser?.id !== s.userId ||
          syncBlocked) return;

      if (error) throw error;

      if (result?.error) {
        throw new Error(result.error);
      }

      const text = String(result?.text || "").trim();

      if (!text) {
        toast("Aucune parole détectée.");
        return;
      }

      input.value = (
        s.previousText + " " + text
      ).trim().slice(0, 500);

      input.dispatchEvent(
        new Event("input", { bubbles: true })
      );

      toast("Dictée terminée.");

    } catch (error) {

      console.error("PULSE Voice V3 :", error);

      if (active === s && !s.cancelled) {
        toast(
          "Transcription impossible : " +
          (error.message || "Erreur inconnue")
        );
      }

    } finally {

      reset(s);

    }

  }

  async function startRecording() {

    if (active || !currentUser || syncBlocked) return;

    if (!navigator.mediaDevices?.getUserMedia ||
        !window.MediaRecorder) {

      toast("Enregistrement vocal non compatible.");
      return;

    }

    const s = {

      userId: currentUser.id,
      previousText: input.value.trim(),
      phase: "starting",
      cancelled: false,
      stream: null,
      recorder: null,
      audioContext: null,
      analyser: null,
      chunks: [],
      levels: Array(48).fill(0)

    };

    active = s;

    mic.disabled = true;
    form.hidden = true;
    panel.hidden = false;

    confirm.disabled = true;
    status.textContent = "Activation du micro...";
    timer.textContent = "00:00";

    try {

      s.stream = await navigator.mediaDevices.getUserMedia({
        audio: true
      });

      if (active !== s || s.cancelled ||
          currentUser?.id !== s.userId ||
          syncBlocked) {

        reset(s);
        return;

      }

      const formats = [
        "audio/mp4",
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus"
      ];

      const mimeType = formats.find(type =>
        MediaRecorder.isTypeSupported(type)
      );

      s.recorder = mimeType
        ? new MediaRecorder(s.stream, { mimeType })
        : new MediaRecorder(s.stream);

      s.recorder.ondataavailable = event => {

        if (event.data.size > 0) {
          s.chunks.push(event.data);
        }

      };

      s.recorder.onstop = () => {

        if (s.cancelled || active !== s) {
          releaseAudio(s);
          return;
        }

        if (s.phase !== "transcribing") {
          reset(s);
          toast("Enregistrement interrompu.");
          return;
        }

        transcribe(s);

      };

      s.recorder.onerror = event => {

        console.error(event);
        s.cancelled = true;
        reset(s);
        toast("Erreur d'enregistrement.");

      };

      s.recorder.start(250);

      s.phase = "recording";
      s.startedAt = Date.now();

      mic.classList.add("listening");
      mic.setAttribute("aria-pressed", "true");

      status.textContent = "Enregistrement";
      confirm.disabled = false;

      // Analyse du volume pour les ondes sonores

      try {

        const AudioContext =
          window.AudioContext ||
          window.webkitAudioContext;

        if (AudioContext) {

          s.audioContext = new AudioContext();

          s.audioContext.resume().catch(() => {});

          s.analyser = s.audioContext.createAnalyser();
          s.analyser.fftSize = 256;

          const source =
            s.audioContext.createMediaStreamSource(s.stream);

          source.connect(s.analyser);

          s.samples = new Uint8Array(
            s.analyser.fftSize
          );

        }

      } catch (error) {

        console.warn("Visualisation audio :", error);

      }

      drawWave(s);

      s.clock = setInterval(() => {

        const seconds = Math.floor(
          (Date.now() - s.startedAt) / 1000
        );

        const minutes = Math.floor(seconds / 60);
        const remaining = seconds % 60;

        timer.textContent =
          String(minutes).padStart(2, "0") +
          ":" +
          String(remaining).padStart(2, "0");

        // Durée maximale : 2 minutes

        if (seconds >= 120) {
          finishRecording();
        }

      }, 200);

    } catch (error) {

      console.error("PULSE Micro :", error);

      if (active === s && !s.cancelled) {

        toast(
          error.name === "NotAllowedError"
            ? "Autorise le microphone dans ton navigateur."
            : "Impossible d'activer le microphone."
        );

      }

      reset(s);

    }

  }

  mic.addEventListener("click", event => {

    event.preventDefault();
    startRecording();

  });

  cancel.addEventListener("click", cancelRecording);

  confirm.addEventListener("click", finishRecording);

  form.addEventListener("submit", cancelRecording, true);

  document.getElementById("pulseAiNewChat")
    ?.addEventListener("click", cancelRecording, true);

  document.addEventListener("visibilitychange", () => {

    if (document.hidden) {
      cancelRecording();
    }

  });

  window.addEventListener("pagehide", cancelRecording);

  const observer = new MutationObserver(() => {

    if (!page.classList.contains("active")) {
      cancelRecording();
    }

  });

  observer.observe(page, {
    attributes: true,
    attributeFilter: ["class"]
  });

  const appShell = document.getElementById("appShell");

  if (appShell) {

    const authObserver = new MutationObserver(() => {

      if (!currentUser ||
          appShell.hidden ||
          appShell.style.display === "none") {

        cancelRecording();

      }

    });

    authObserver.observe(appShell, {
      attributes: true,
      attributeFilter: ["style", "hidden", "class"]
    });

  }

})();


// ========================================
// PULSE - ÉcoleDirecte AUTO SYNC V2
// ========================================

let schoolAutoSyncLastAttempt = 0;
let schoolAutoSyncOwner = null;

async function autoSyncEcoleDirecte(force = false) {

  if (!currentUser || syncBlocked ||
      schoolRequestRunning || document.hidden ||
      !navigator.onLine) return;

  const userId = currentUser.id;

  if (schoolAutoSyncOwner !== userId) {
    schoolAutoSyncOwner = userId;
    schoolAutoSyncLastAttempt = 0;
  }



  const now = Date.now();

  const minimumDelay = force
  ? 30000
  : 600000;

  if (now - schoolAutoSyncLastAttempt < minimumDelay) {
    return;
  }

  schoolAutoSyncLastAttempt = now;

  try {

    const previousSchedule = JSON.stringify(
      data.schoolSchedule || []
    );

    const success = await syncEcoleDirecteEvents();

    if (currentUser?.id !== userId ||
        syncBlocked || !success) return;

    const newSchedule = JSON.stringify(
      data.schoolSchedule || []
    );

    if (previousSchedule !== newSchedule) {

      save();

      toast("Emploi du temps actualisé automatiquement.");

    }

  } catch (error) {

    console.warn("PULSE - ÉcoleDirecte Auto Sync", error);

  }

}

// Synchronisation toutes les 5 minutes

setInterval(() => {
  autoSyncEcoleDirecte();
}, 600000);

// Synchronisation au retour dans PULSE

document.addEventListener("visibilitychange", () => {

  if (!document.hidden) {
    autoSyncEcoleDirecte(true);
  }

});

// Synchronisation au retour de la connexion Internet

window.addEventListener("online", () => {
  autoSyncEcoleDirecte(true);
});

// Réouverture de la page

window.addEventListener("pageshow", () => {
  autoSyncEcoleDirecte(true);
});

window.addEventListener("focus", () => {
  autoSyncEcoleDirecte(true);
});

// ========================================
// PULSE - Notifications scolaires serveur
// ========================================

var schoolServerNotifications = [];
var schoolNotificationsOwner = null;
var schoolNotificationsRunning = false;

async function syncSchoolNotifications() {

  if (!currentUser || syncBlocked ||
      schoolNotificationsRunning ||
      !navigator.onLine) return;

  const userId = currentUser.id;

  schoolNotificationsRunning = true;

  try {

    const { data: rows, error } = await supabaseClient
      .from("ecoledirecte_notifications")
      .select("id,title,message,created_at,read_at")
      .eq("user_id", userId)
.is("dismissed_at", null)
.order("created_at", { ascending: false })
.limit(200);

    if (error) throw error;

    if (currentUser?.id !== userId ||
        syncBlocked) return;

    schoolNotificationsOwner = userId;

    schoolServerNotifications = (rows || []).map(n => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: "event",
      date: n.created_at,
      read: Boolean(n.read_at)
    }));

    renderNotifications();

  } catch (error) {

    console.warn("PULSE - Notifications scolaires", error);

  } finally {

    schoolNotificationsRunning = false;

  }

}

function getSchoolNotifications() {

  if (!currentUser || syncBlocked ||
      schoolNotificationsOwner !== currentUser.id) {
    return [];
  }

  return schoolServerNotifications || [];

}

setInterval(() => {
  if (!document.hidden) {
    syncSchoolNotifications();
  }
}, 30000);

window.addEventListener("focus", () => {
  syncSchoolNotifications();
});

window.addEventListener("online", () => {
  syncSchoolNotifications();
});
// Midway Now — prototype app logic (no build step).
// State:
//   midway.lang      "en" | "es"                          (per phone)
//   midway.crewName  picked crew name                     (per phone)
//   midway.statuses  { rideId: "open" | "down" | "closed" }  (cache of shared state)
//   midway.updatedAt ISO time of the last applied status change
//   midway.queue     [ { rideId, status, at, by } ]  changes made while offline
//   midway.log       [ string ]  recent sync log lines (newest first, max 20)
//
// Shared backend: when data.js carries a `backend` block and the Supabase
// client library loaded, statuses live in the Supabase `ride_status` table
// and every phone sees the same board: writes go to the backend, and a
// realtime subscription applies other phones' changes as they happen.
// Every change is also written to `status_log` (who / what / when), and
// the crew Sync Log is rebuilt from that shared history. If the backend
// is unreachable (or absent), the board falls back to the original
// per-phone local behavior and offline changes queue until they can sync.
(function () {
  "use strict";
  var D = window.MIDWAY_DATA;

  var STRINGS = {
    en: {
      guestView: "Guest Board", crewView: "Crew",
      openDates: "Open", lastUpdated: "Last updated", autoRefresh: "· board refreshes every 30s",
      rideStatus: "Ride Status", showTimes: "Show Times", foodStands: "Food & Prices",
      grounds: "Grounds Essentials", height: "Height req.",
      statusOpen: "OPEN", statusDown: "DOWN", statusClosed: "CLOSED",
      noFood: "No food stands added yet.",
      restrooms: "Restrooms", firstAid: "First aid", lostFound: "Lost & found",
      crewTitle: "Crew — Ride Status Control",
      prototypeNote: "Prototype: no sign-in yet. Anyone with this page can change status — do not share the crew view publicly.",
      workingAs: "Working as", pickName: "Pick your name first",
      simulateOffline: "Simulate offline", pending: "Pending updates",
      online: "ONLINE", offline: "OFFLINE",
      syncLog: "Sync Log", noLog: "No sync activity yet.",
      pendingChip: "pending", footerNote: "Prototype for Paul Maurer Shows"
    },
    es: {
      guestView: "Tablero del público", crewView: "Equipo",
      openDates: "Abierto", lastUpdated: "Última actualización", autoRefresh: "· el tablero se actualiza cada 30 s",
      rideStatus: "Estado de las atracciones", showTimes: "Horarios de espectáculos", foodStands: "Comida y precios",
      grounds: "Servicios del recinto", height: "Estatura mín.",
      statusOpen: "ABIERTO", statusDown: "FUERA DE SERVICIO", statusClosed: "CERRADO",
      noFood: "Aún no se han agregado puestos de comida.",
      restrooms: "Baños", firstAid: "Primeros auxilios", lostFound: "Objetos perdidos",
      crewTitle: "Equipo — Control de estado de atracciones",
      prototypeNote: "Prototipo: aún sin inicio de sesión. Cualquiera con esta página puede cambiar el estado — no comparta la vista del equipo públicamente.",
      workingAs: "Trabajando como", pickName: "Primero elige tu nombre",
      simulateOffline: "Simular sin conexión", pending: "Actualizaciones pendientes",
      online: "EN LÍNEA", offline: "SIN CONEXIÓN",
      syncLog: "Registro de sincronización", noLog: "Aún no hay actividad de sincronización.",
      pendingChip: "pendiente", footerNote: "Prototipo para Paul Maurer Shows"
    }
  };

  // ---------- state helpers ----------
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }

  var lang = load("midway.lang", "en");
  var statuses = load("midway.statuses", null);
  if (!statuses) { // first run: seed from data.js
    statuses = {};
    D.rides.forEach(function (r) { statuses[r.id] = r.status; });
    save("midway.statuses", statuses);
  }
  var updatedAt = load("midway.updatedAt", null);
  var queue = load("midway.queue", []);
  var log = load("midway.log", []);
  var view = "guest";
  var simOffline = false;
  var crewName = load("midway.crewName", null);
  var nameHint = false;
  // Last backend timestamp seen per ride — lets the realtime echo of our
  // own write be recognized and not logged twice.
  var remoteStamp = {};

  function t(key) { return STRINGS[lang][key] || key; }
  function statusLabel(s) { return t("status" + s.charAt(0).toUpperCase() + s.slice(1)); }
  function isOnline() { return !simOffline && navigator.onLine; }
  function fmtTime(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    return d.toLocaleString(lang === "es" ? "es-US" : "en-US");
  }
  function addLog(msg) {
    log.unshift(new Date().toLocaleTimeString() + " — " + msg);
    log = log.slice(0, 20);
    save("midway.log", log);
  }
  function rideName(id) {
    for (var i = 0; i < D.rides.length; i++) if (D.rides[i].id === id) return D.rides[i].name;
    return id;
  }

  // ---------- backend (Supabase) ----------
  var sb = null;
  if (D.backend && window.supabase && window.supabase.createClient) {
    try { sb = window.supabase.createClient(D.backend.url, D.backend.key); }
    catch (e) { sb = null; }
  }
  function backendReady() { return !!sb && isOnline(); }

  // One shared write: upsert the ride's current status + append to the
  // shared history. Resolves true on success, false on any failure.
  function backendWrite(rideId, status, by, at) {
    if (!sb) return Promise.resolve(false);
    return sb.from("ride_status")
      .upsert({ ride_id: rideId, status: status, updated_by: by, updated_at: at })
      .then(function (res) {
        if (res.error) return false;
        remoteStamp[rideId] = at;
        return sb.from("status_log")
          .insert({ ride_id: rideId, status: status, changed_by: by, changed_at: at })
          .then(function (res2) { return !res2.error; });
      })
      .catch(function () { return false; });
  }

  function applyStatus(rideId, status, at) {
    statuses[rideId] = status;
    updatedAt = at;
    save("midway.statuses", statuses);
    save("midway.updatedAt", updatedAt);
  }

  // Pull the shared board once (on load and on reconnect).
  function syncFromBackend() {
    if (!backendReady()) return;
    sb.from("ride_status").select("ride_id,status,updated_by,updated_at")
      .then(function (res) {
        if (res.error || !res.data) return;
        res.data.forEach(function (row) {
          if (statuses[row.ride_id] !== undefined || D.rides.some(function (r) { return r.id === row.ride_id; })) {
            statuses[row.ride_id] = row.status;
            remoteStamp[row.ride_id] = row.updated_at;
            if (!updatedAt || row.updated_at > updatedAt) updatedAt = row.updated_at;
          }
        });
        save("midway.statuses", statuses);
        save("midway.updatedAt", updatedAt);
        render();
      })
      .catch(function () {});
    // Rebuild the crew log from the shared history so every phone
    // shows the same "who changed what" list.
    sb.from("status_log").select("ride_id,status,changed_by,changed_at")
      .order("changed_at", { ascending: false }).limit(20)
      .then(function (res) {
        if (res.error || !res.data || res.data.length === 0) return;
        log = res.data.map(function (row) {
          return new Date(row.changed_at).toLocaleTimeString() + " — " +
            rideName(row.ride_id) + " → " + statusLabel(row.status) +
            " — " + (row.changed_by || "?") + " (synced)";
        });
        save("midway.log", log);
        render();
      })
      .catch(function () {});
  }

  // Live updates from other phones.
  function subscribeBackend() {
    if (!sb) return;
    sb.channel("ride-status-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "ride_status" }, function (payload) {
        var row = payload.new;
        if (!row || !row.ride_id) return;
        if (remoteStamp[row.ride_id] === row.updated_at) return; // echo of a known write
        remoteStamp[row.ride_id] = row.updated_at;
        applyStatus(row.ride_id, row.status, row.updated_at);
        addLog(rideName(row.ride_id) + " → " + statusLabel(row.status) + " — " + (row.updated_by || "?") + " (synced)");
        render();
      })
      .subscribe();
  }

  // ---------- status changes + offline queue ----------
  function queueChange(rideId, status, at, by) {
    queue.push({ rideId: rideId, status: status, at: at, by: by });
    save("midway.queue", queue);
    addLog(rideName(rideId) + " → " + statusLabel(status) + " — " + by + " (queued offline)");
  }

  function setStatus(rideId, status) {
    if (!crewName) { // name picker first, so the log can say who did it
      nameHint = true;
      render();
      return;
    }
    nameHint = false;
    var at = new Date().toISOString();
    if (backendReady()) {
      backendWrite(rideId, status, crewName, at).then(function (ok) {
        if (ok) {
          applyStatus(rideId, status, at);
          addLog(rideName(rideId) + " → " + statusLabel(status) + " — " + crewName + " (synced)");
        } else {
          // Backend hiccup while "online": don't lose the change.
          queueChange(rideId, status, at, crewName);
        }
        render();
      });
    } else if (isOnline()) {
      // No backend configured/reachable: original local-only behavior.
      applyStatus(rideId, status, at);
      addLog(rideName(rideId) + " → " + statusLabel(status) + " — " + crewName + " (synced)");
      render();
    } else {
      // Offline: queue only. The guest board keeps showing the last synced
      // state until the queue flushes on reconnect — like a real fairgrounds
      // dead zone where the office board can't see the change yet.
      queueChange(rideId, status, at, crewName);
      render();
    }
  }

  function flushQueue() {
    if (!isOnline() || queue.length === 0) return;
    if (!sb) {
      // Local-only mode: queued items simply apply, as before.
      var items0 = queue.slice();
      queue = [];
      items0.forEach(function (item) {
        applyStatus(item.rideId, item.status, item.at);
        addLog(rideName(item.rideId) + " → " + statusLabel(item.status) + " — " + (item.by || "?") + " (synced)");
      });
      save("midway.queue", queue);
      addLog("Back online — synced " + items0.length + " queued update" + (items0.length === 1 ? "" : "s") + ".");
      render();
      return;
    }
    // Backend mode: write each queued change in order; stop at the first
    // failure and keep the rest queued for the next reconnect.
    var items = queue.slice();
    var done = 0;
    function next() {
      if (done >= items.length) {
        queue = queue.slice(items.length);
        save("midway.queue", queue);
        if (done > 0) addLog("Back online — synced " + done + " queued update" + (done === 1 ? "" : "s") + ".");
        render();
        return;
      }
      var item = items[done];
      backendWrite(item.rideId, item.status, item.by || "?", item.at).then(function (ok) {
        if (!ok) { // keep this and the rest queued
          queue = queue.slice(done);
          save("midway.queue", queue);
          render();
          return;
        }
        applyStatus(item.rideId, item.status, item.at);
        addLog(rideName(item.rideId) + " → " + statusLabel(item.status) + " — " + (item.by || "?") + " (synced)");
        done++;
        next();
      });
    }
    next();
  }

  function pendingFor(id) {
    var p = null;
    queue.forEach(function (q) { if (q.rideId === id) p = q.status; });
    return p;
  }

  // ---------- rendering ----------
  function el(id) { return document.getElementById(id); }

  function renderStatic() {
    document.querySelectorAll("[data-i18n]").forEach(function (node) {
      node.textContent = t(node.getAttribute("data-i18n"));
    });
    el("companyName").textContent = D.company;
    el("eventName").textContent = D.event.name;
    el("eventTagline").textContent = D.event.tagline[lang];
    el("eventDates").textContent = D.event.opens + " – " + D.event.closes;
    el("langEn").classList.toggle("active", lang === "en");
    el("langEs").classList.toggle("active", lang === "es");
    el("viewGuest").classList.toggle("active", view === "guest");
    el("viewCrew").classList.toggle("active", view === "crew");
    el("guestView").hidden = view !== "guest";
    el("crewView").hidden = view !== "crew";
  }

  function renderRides() {
    el("rideList").innerHTML = D.rides.map(function (r) {
      var s = statuses[r.id];
      return '<div class="ride-card status-' + s + '">' +
        '<div><div class="ride-name">' + r.name + "</div>" +
        '<div class="ride-height">' + t("height") + ": " + (r.heightRequirement || "—") + "</div></div>" +
        '<span class="status-pill ' + s + '">' + statusLabel(s) + "</span></div>";
    }).join("");
    el("lastUpdated").textContent = fmtTime(updatedAt);
  }

  function renderShowsGroundsFood() {
    el("showList").innerHTML = D.shows.map(function (s) {
      return "<li><strong>" + s.name[lang] + "</strong> — " + s.starts[lang] + "</li>";
    }).join("");
    el("groundsList").innerHTML = D.grounds.map(function (g) {
      return "<li><strong>" + t(g.key) + "</strong> — " + g.value[lang] + "</li>";
    }).join("");
    if (D.foodStands.length === 0) {
      el("foodList").innerHTML = '<p class="empty-note">' + t("noFood") + "</p>";
    } else {
      el("foodList").innerHTML = D.foodStands.map(function (stand) {
        var items = stand.items.map(function (i) { return "<li>" + i.name + " — " + i.price + "</li>"; }).join("");
        return "<strong>" + stand.name + '</strong><ul class="plain-list">' + items + "</ul>";
      }).join("");
    }
  }

  function renderCrew() {
    el("crewPicker").innerHTML = (D.crew || []).map(function (name) {
      return '<button type="button" data-crew="' + name + '"' +
        (crewName === name ? ' class="active"' : "") + ">" + name + "</button>";
    }).join("");
    el("crewPicker").querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        crewName = b.getAttribute("data-crew");
        nameHint = false;
        save("midway.crewName", crewName);
        render();
      });
    });
    var hint = el("pickerHint");
    hint.hidden = !nameHint;
    if (nameHint) hint.textContent = t("pickName");
    var online = isOnline();
    var badge = el("connBadge");
    badge.textContent = online ? t("online") : t("offline");
    badge.className = "conn-badge " + (online ? "online" : "offline");
    el("pendingBadge").textContent = queue.length;
    el("crewRideList").innerHTML = D.rides.map(function (r) {
      var s = statuses[r.id];
      var pend = pendingFor(r.id);
      var buttons = ["open", "down", "closed"].map(function (st) {
        return '<button type="button" data-ride="' + r.id + '" data-status="' + st + '"' +
          (s === st ? ' class="sel-' + st + '"' : "") + ">" + statusLabel(st) + "</button>";
      }).join("");
      return '<div class="ride-card status-' + s + '"><div><div class="ride-name">' + r.name + "</div>" +
        (pend ? '<span class="pending-chip">' + t("pendingChip") + ": " + statusLabel(pend) + "</span>" : "") +
        '</div><div class="crew-buttons">' + buttons + "</div></div>";
    }).join("");
    el("crewRideList").querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () { setStatus(b.getAttribute("data-ride"), b.getAttribute("data-status")); });
    });
    el("syncLog").innerHTML = log.length
      ? log.map(function (line) { return "<li>" + line + "</li>"; }).join("")
      : '<li class="empty-note">' + t("noLog") + "</li>";
  }

  function render() { renderStatic(); renderRides(); renderShowsGroundsFood(); renderCrew(); }

  // ---------- wiring ----------
  el("langEn").addEventListener("click", function () { lang = "en"; save("midway.lang", lang); render(); });
  el("langEs").addEventListener("click", function () { lang = "es"; save("midway.lang", lang); render(); });
  el("viewGuest").addEventListener("click", function () { view = "guest"; render(); });
  el("viewCrew").addEventListener("click", function () { view = "crew"; render(); });
  el("simOffline").addEventListener("change", function (e) {
    simOffline = e.target.checked;
    if (isOnline()) { flushQueue(); syncFromBackend(); } else render();
  });
  window.addEventListener("online", function () { flushQueue(); syncFromBackend(); });
  window.addEventListener("offline", render);
  // Guest board "auto-refresh": re-render clock/labels every 30 seconds.
  // (Live status changes arrive instantly via the realtime subscription.)
  setInterval(render, 30000);

  render();
  flushQueue();
  syncFromBackend();
  subscribeBackend();
})();

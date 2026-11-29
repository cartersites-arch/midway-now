// Midway Now — prototype app logic (no dependencies, no build step).
// State lives in localStorage so the demo survives reloads:
//   midway.lang      "en" | "es"
//   midway.crewName  picked crew name (stamps status changes in the log)
//   midway.statuses  { rideId: "open" | "down" | "closed" }  (last SYNCED state)
//   midway.updatedAt ISO time of the last applied (synced) status change
//   midway.queue     [ { rideId, status, at, by } ]  changes made while offline
//   midway.log       [ string ]  recent sync log lines (newest first, max 20)
// A real backend would replace the queue flush + statuses with API calls.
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

  // ---------- status changes + offline queue ----------
  function applyStatus(rideId, status, at) {
    statuses[rideId] = status;
    updatedAt = at;
    save("midway.statuses", statuses);
    save("midway.updatedAt", updatedAt);
  }

  function setStatus(rideId, status) {
    if (!crewName) { // name picker first, so the log can say who did it
      nameHint = true;
      render();
      return;
    }
    nameHint = false;
    var at = new Date().toISOString();
    if (isOnline()) {
      applyStatus(rideId, status, at);
      addLog(rideName(rideId) + " → " + statusLabel(status) + " — " + crewName + " (synced)");
    } else {
      // Offline: queue only. The guest board keeps showing the last synced
      // state until the queue flushes on reconnect — like a real fairgrounds
      // dead zone where the office board can't see the change yet.
      queue.push({ rideId: rideId, status: status, at: at, by: crewName });
      save("midway.queue", queue);
      addLog(rideName(rideId) + " → " + statusLabel(status) + " — " + crewName + " (queued offline)");
    }
    render();
  }

  function flushQueue() {
    if (!isOnline() || queue.length === 0) return;
    var n = queue.length;
    var items = queue.slice();
    queue = [];
    items.forEach(function (item) {
      applyStatus(item.rideId, item.status, item.at);
      addLog(rideName(item.rideId) + " → " + statusLabel(item.status) + " — " + (item.by || "?") + " (synced)");
    });
    save("midway.queue", queue);
    addLog("Back online — synced " + n + " queued update" + (n === 1 ? "" : "s") + ".");
    render();
  }

  function rideName(id) {
    for (var i = 0; i < D.rides.length; i++) if (D.rides[i].id === id) return D.rides[i].name;
    return id;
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
    if (isOnline()) flushQueue(); else render();
  });
  window.addEventListener("online", flushQueue);
  window.addEventListener("offline", render);
  // Guest board "auto-refresh": re-render clock/labels every 30 seconds,
  // matching the 30-second status refresh in the original build.
  setInterval(render, 30000);

  render();
  flushQueue();
})();

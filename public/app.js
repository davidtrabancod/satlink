(() => {
  const $ = (selector) => document.querySelector(selector);
  const state = {
    group: "stations", name: "ISS (ZARYA)", tab: "sky", catalog: [], mission: null, refreshing: false,
    missionRequest: 0, missionController: null, catalogRequest: 0, catalogController: null, catalogTimer: 0,
    countdownTarget: null,
  };
  const tabNames = { sky: "Mi cielo", passes: "Pases", radar: "Sat-Radar" };
  const requestedView = new URLSearchParams(window.location.search).get("view");
  if (Object.hasOwn(tabNames, requestedView)) state.tab = requestedView;
  else if (["globe", "tracker", "rf"].includes(requestedView)) state.tab = "sky"; // retired views and old links land on Mi cielo
  try {
    const previousSelection = JSON.parse(window.sessionStorage.getItem("satlinkSelection") || "null");
    if (["stations", "starlink", "geo", "active"].includes(previousSelection?.group) && typeof previousSelection.name === "string" && previousSelection.name.length < 100) {
      state.group = previousSelection.group;
      state.name = previousSelection.name;
      $("#group-select").value = state.group;
      if (state.group !== "stations" || state.name !== "ISS (ZARYA)") $("#satellite-search").value = state.name;
    }
  } catch (_) {}

  function rememberSelection() {
    try { window.sessionStorage.setItem("satlinkSelection", JSON.stringify({ group: state.group, name: state.name })); } catch (_) {}
  }

  function showNotice(message, kind = "") {
    const notice = $("#notice");
    notice.textContent = message;
    notice.className = `notice ${kind}`;
    notice.hidden = !message;
  }

  async function api(path, options = {}) {
    const response = await fetch(path, { headers: { Accept: "application/json" }, ...options });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || `Error ${response.status}`);
    return body;
  }

  function queryParams(includeTrack = false) {
    const query = new URLSearchParams({
      group: state.group, name: state.name,
      lat: $("#latitude").value || "43.5357", lon: $("#longitude").value || "-5.6615",
      alt: $("#altitude").value || "10", min_el: $("#elevation-mask").value || "10",
      include_track: String(includeTrack),
    });
    return query.toString();
  }

  async function loadCatalog({ searchOnly = false } = {}) {
    const requestId = ++state.catalogRequest;
    state.catalogController?.abort();
    const controller = new AbortController();
    state.catalogController = controller;
    const groupSelect = $("#group-select");
    if (!searchOnly) { groupSelect.disabled = true; showNotice("Conectando con CelesTrak…"); }
    try {
      const params = new URLSearchParams({ group: state.group, search: $("#satellite-search").value.trim(), limit: "100" });
      const result = await api(`/api/catalog?${params}`, { signal: controller.signal });
      if (requestId !== state.catalogRequest) return;
      state.catalog = result.satellites;
      const select = $("#satellite-select");
      select.replaceChildren(...state.catalog.map((satellite) => {
        const option = document.createElement("option");
        option.value = satellite.name;
        option.textContent = satellite.name;
        return option;
      }));
      const currentOption = state.catalog.find((satellite) => satellite.name === state.name);
      if (searchOnly) {
        select.value = currentOption?.name || "";
      } else {
        const preferred = currentOption || state.catalog.find((satellite) => satellite.name === "ISS (ZARYA)") || state.catalog[0];
        state.name = preferred.name;
        select.value = state.name;
        rememberSelection();
      }
      const total = Number(result.total || 0);
      $("#satellite-count").textContent = total > result.returned
        ? `Mostrando ${result.returned} de ${total.toLocaleString("es-ES")} satélites. Afina la búsqueda para encontrar el resto.`
        : `${total.toLocaleString("es-ES")} satélite${total === 1 ? "" : "s"} disponible${total === 1 ? "" : "s"}.`;
      if (!searchOnly) {
        if (result.stale) {
          const date = result.fetched_at ? new Date(result.fetched_at).toLocaleString("es-ES", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" }) : "fecha desconocida";
          showNotice(`CelesTrak no ha entregado datos nuevos. Se usa una copia de respaldo del ${date} UTC; las predicciones pueden estar desactualizadas.`, "warning");
        } else showNotice("");
        await loadMission();
      }
    } catch (error) {
      if (error.name !== "AbortError" && requestId === state.catalogRequest) {
        if (searchOnly) $("#satellite-count").textContent = `No se pudo buscar: ${error.message}`;
        else throw error;
      }
    } finally {
      if (requestId === state.catalogRequest && !searchOnly) groupSelect.disabled = false;
    }
  }

  async function loadMission() {
    const stationInputs = ["#latitude", "#longitude", "#altitude", "#elevation-mask"].map($);
    const invalidInput = stationInputs.find((input) => !input.checkValidity());
    if (invalidInput) { invalidInput.reportValidity(); return; }
    const requestId = ++state.missionRequest;
    state.missionController?.abort();
    const controller = new AbortController();
    state.missionController = controller;
    state.refreshing = true;
    try {
      const hasTrack = state.tab === "sky";
      const result = await api(`/api/mission?${queryParams(hasTrack)}`, { signal: controller.signal });
      if (requestId !== state.missionRequest) return;
      state.mission = result;
      updateDashboard();
      if (result.track) window.dispatchEvent(new CustomEvent("satlink:mission", { detail: { mission: result, group: state.group, name: state.name, station: { lat: Number($("#latitude").value), lon: Number($("#longitude").value) } } }));
      if (state.tab === "passes") renderPasses();
    } catch (error) {
      if (error.name !== "AbortError" && requestId === state.missionRequest) showNotice(`No se pudo actualizar la telemetría: ${error.message}`, "error");
    } finally {
      if (requestId === state.missionRequest) state.refreshing = false;
    }
  }

  function updateDashboard() {
    const mission = state.mission;
    if (!mission) return;
    const sat = mission.state;
    $("#hud-station").textContent = `${Number($("#latitude").value).toFixed(2)}°, ${Number($("#longitude").value).toFixed(2)}°`;
    $("#hud-pass-label").textContent = mission.pass_status.label;
    $("#hud-countdown").textContent = mission.pass_status.countdown;
    state.countdownTarget = mission.pass_status.event_timestamp;
  }

  function renderPasses() {
    const body = $("#passes-body");
    const passes = state.mission?.passes || [];
    body.replaceChildren();
    $("#passes-empty").hidden = passes.length > 0;
    for (const [index, pass] of passes.entries()) {
      const row = document.createElement("tr");
      if (index === 0) row.classList.add("next-pass");
      const aos = new Date(pass.aos_time);
      const los = new Date(pass.los_time);
      const duration = Math.floor(pass.duration_seconds);
      const values = [
        `${aos.toISOString().slice(0, 10)} ${aos.toISOString().slice(11, 19)}`,
        `${pass.max_elevation.toFixed(1)}°`,
        los.toISOString().slice(11, 19),
        `${Math.floor(duration / 60)}m ${duration % 60}s`,
      ];
      for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
  }

  function setTab(tab) {
    if (!tabNames[tab]) return;
    state.tab = tab;
    try { window.sessionStorage.setItem("satlinkActiveView", tab); } catch (_) {}
    document.querySelectorAll(".nav-tab").forEach((button) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    });
    document.querySelectorAll(".view").forEach((view) => { view.hidden = view.id !== `${tab}-view`; });
    document.body.className = document.body.className.replace(/\btab-\w+/g, "").trim();
    document.body.classList.add(`tab-${tab}`);
    document.body.classList.toggle("radar-mode", tab === "radar");
    if (tab === "radar") window.SatRadar?.activate();
    else window.SatRadar?.deactivate();
    if (["sky", "passes"].includes(tab)) loadMission();
    if (tab === "passes" && state.mission) renderPasses();
    window.dispatchEvent(new CustomEvent("satlink:tab", { detail: tab }));
    window.scrollTo({ top: 0 });
  }

  function setupEvents() {
    let guideScrollFrame = 0;
    const stopGuideScroll = () => {
      if (guideScrollFrame) cancelAnimationFrame(guideScrollFrame);
      guideScrollFrame = 0;
    };
    window.addEventListener("wheel", stopGuideScroll, { passive: true });
    window.addEventListener("touchstart", stopGuideScroll, { passive: true });
    document.querySelectorAll(".sat-card-nav .card-nav-card[href^='#']").forEach((link) => {
      link.addEventListener("click", (event) => {
        event.preventDefault();
        const targetId = link.getAttribute("href");
        const section = $(targetId);
        if (!section) return;
        stopGuideScroll();
        if (window.location.hash !== targetId) window.history.pushState(null, "", targetId);
        const from = window.scrollY;
        const destination = Math.min(
          Math.max(0, section.getBoundingClientRect().top + from - 100),
          Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        );
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          window.scrollTo(0, destination);
          return;
        }
        const duration = 420;
        const start = performance.now();
        const animate = (now) => {
          const progress = Math.min(1, (now - start) / duration);
          const eased = 1 - (1 - progress) ** 3;
          window.scrollTo(0, from + (destination - from) * eased);
          guideScrollFrame = progress < 1 ? requestAnimationFrame(animate) : 0;
        };
        guideScrollFrame = requestAnimationFrame(animate);
      });
    });
    window.addEventListener("satlink:open-satellite", async (event) => {
      const { group, name } = event.detail;
      state.group = group;
      state.name = name;
      $("#group-select").value = group;
      $("#satellite-search").value = name;
      try { await loadCatalog(); setTab("sky"); }
      catch (error) { showNotice(`No se pudo abrir la ficha orbital: ${error.message}`, "error"); }
    });
    document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.tab)));
    const sidebar = $("#sidebar"), scrim = $("#scrim"), openButton = $("#sidebar-open"), closeButton = $("#sidebar-close");
    const setSidebar = (open) => {
      sidebar.classList.toggle("hidden", !open);
      scrim.hidden = !open;
      openButton.setAttribute("aria-expanded", String(open));
      closeButton.setAttribute("aria-expanded", String(open));
      if (open) closeButton.focus(); else if (document.activeElement && sidebar.contains(document.activeElement)) openButton.focus();
    };
    sidebar.classList.add("hidden");
    openButton.addEventListener("click", () => setSidebar(sidebar.classList.contains("hidden")));
    closeButton.addEventListener("click", () => setSidebar(false));
    scrim.addEventListener("click", () => setSidebar(false));
    window.addEventListener("keydown", (event) => { if (event.key === "Escape" && !sidebar.classList.contains("hidden")) setSidebar(false); });
    $("#group-select").addEventListener("change", async (event) => {
      const previousGroup = state.group;
      state.group = event.target.value;
      $("#satellite-search").value = "";
      try { await loadCatalog(); }
      catch (error) {
        if (error.name !== "AbortError") { state.group = previousGroup; event.target.value = previousGroup; showNotice(error.message, "error"); }
      }
    });
    $("#satellite-search").addEventListener("input", () => {
      window.clearTimeout(state.catalogTimer);
      state.catalogTimer = window.setTimeout(() => loadCatalog({ searchOnly: true }), 250);
    });
    $("#satellite-select").addEventListener("change", (event) => { state.name = event.target.value; rememberSelection(); loadMission(); });
    $("#elevation-mask").addEventListener("input", (event) => { $("#elevation-value").value = `${event.target.value}°`; });
    ["#latitude", "#longitude", "#altitude", "#elevation-mask"].forEach((selector) => $(selector).addEventListener("change", () => loadMission()));
    document.querySelectorAll("[data-step]").forEach((button) => button.addEventListener("click", () => {
      const input = $(`#${button.dataset.target}`), increment = Number(button.dataset.increment || input.step || 1);
      const decimals = Math.max((input.value.split(".")[1] || "").length, (String(increment).split(".")[1] || "").length);
      const step = increment * (button.dataset.step === "+" ? 1 : -1);
      const next = Math.max(Number(input.min), Math.min(Number(input.max), Number(input.value || 0) + step));
      input.value = decimals ? next.toFixed(decimals) : String(next);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }));
    $("#geolocate").addEventListener("click", () => {
      const button = $("#geolocate"), label = $("#location-label"), icon = button.querySelector(".location-icon"), status = $("#location-status");
      const showError = (message) => {
        button.disabled = false;
        button.classList.remove("is-loading", "is-success");
        button.setAttribute("aria-busy", "false");
        label.textContent = button.classList.contains("using") ? "Ubicación activa" : "Usar mi ubicación";
        icon.textContent = button.classList.contains("using") ? "✓" : "⌖";
        status.textContent = message;
        status.classList.add("is-error");
        status.hidden = false;
      };
      if (!navigator.geolocation) { showError("Este navegador no admite geolocalización."); return; }
      status.hidden = true;
      status.classList.remove("is-error");
      button.disabled = true;
      button.classList.remove("using", "is-success");
      button.classList.add("is-loading");
      button.setAttribute("aria-busy", "true");
      label.textContent = "Localizando…";
      icon.textContent = "";
      navigator.geolocation.getCurrentPosition((position) => {
        $("#latitude").value = position.coords.latitude.toFixed(4); $("#longitude").value = position.coords.longitude.toFixed(4);
        if (position.coords.altitude !== null) $("#altitude").value = position.coords.altitude.toFixed(0);
        button.disabled = false;
        button.classList.remove("is-loading");
        button.classList.add("using", "is-success");
        button.setAttribute("aria-busy", "false");
        icon.textContent = "✓";
        label.textContent = "Ubicación activa";
        window.setTimeout(() => button.classList.remove("is-success"), 1100);
        loadMission();
      }, (error) => {
        showError(error.code === 1 ? "Permite el acceso a la ubicación en el navegador." : "No se pudo obtener la ubicación actual.");
      }, { enableHighAccuracy: true, timeout: 10000 });
    });
  }

  function updateClock() {
    $("#hud-clock").textContent = `${new Date().toISOString().slice(11, 19)} UTC`;
    const topbarClock = $("#topbar-clock");
    if (topbarClock) topbarClock.textContent = `${new Date().toISOString().slice(11, 16)} UTC`;
    if (state.countdownTarget) {
      const seconds = Math.max(0, state.countdownTarget - Math.floor(Date.now() / 1000));
      if (seconds === 0) loadMission();
      else if (state.mission?.pass_status.active) $("#hud-countdown").textContent = `PASE ACTIVO (${Math.floor(seconds / 60)}m ${seconds % 60}s)`;
      else { const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60), rest = seconds % 60; $("#hud-countdown").textContent = `T- ${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`; }
    }
  }

  setupEvents();
  try { window.sessionStorage.setItem("satlinkActiveView", state.tab); } catch (_) {}
  if (state.tab !== "sky") setTab(state.tab);
  updateClock();
  window.setInterval(updateClock, 1000);
  // The sky view interpolates along the orbit track, so it only needs a refresh every 20 s.
  window.setInterval(() => { if (!document.hidden && state.tab === "sky") loadMission(); }, 20000);
  loadCatalog().catch((error) => showNotice(`No se pudieron cargar los satélites: ${error.message}`, "error"));

  window.SatLink = {
    notify: (message) => showNotice(message, "warning"),
    select: async (group, name) => {
      state.group = group;
      state.name = name;
      $("#group-select").value = group;
      $("#satellite-search").value = name;
      try { await loadCatalog(); } catch (error) { showNotice(`No se pudo cargar ${name}: ${error.message}`, "error"); }
    },
  };
})();

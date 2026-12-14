(() => {
  const $ = (selector) => document.querySelector(selector);
  const state = {
    group: "stations", name: "ISS (ZARYA)", tab: "sky", catalog: [], mission: null, refreshing: false,
    missionRequest: 0, missionController: null, catalogRequest: 0, catalogController: null, catalogTimer: 0, rfRequest: 0, rfController: null, rfTimer: 0,
    world: null,
    countdownTarget: null,
    map: { zoom: 1, x: 0, y: 0, width: 1080, height: 540, scale: 1, ox: 0, oy: 0, dpr: 1 },
  };
  const tabNames = { sky: "Mi cielo", tracker: "Mapa 2D", passes: "Pases", rf: "Enlace", radar: "Sat-Radar" };
  const requestedView = new URLSearchParams(window.location.search).get("view");
  if (Object.hasOwn(tabNames, requestedView)) state.tab = requestedView;
  else if (requestedView === "globe") state.tab = "sky";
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
      const hasTrack = state.tab === "tracker" || state.tab === "sky";
      const result = await api(`/api/mission?${queryParams(hasTrack)}`, { signal: controller.signal });
      if (requestId !== state.missionRequest) return;
      state.mission = result;
      updateDashboard();
      if (result.track) window.dispatchEvent(new CustomEvent("satlink:mission", { detail: { mission: result, group: state.group, name: state.name, station: { lat: Number($("#latitude").value), lon: Number($("#longitude").value) } } }));
      if (state.tab === "tracker") drawTracker();
      if (state.tab === "passes") renderPasses();
      if (state.tab === "rf") calculateRf();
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
    $("#metric-lat").textContent = `${sat.latitude.toFixed(4)}°`;
    $("#metric-lon").textContent = `${sat.longitude.toFixed(4)}°`;
    $("#metric-alt").textContent = `${sat.altitude_km.toFixed(2)} km`;
    $("#metric-speed").textContent = `${sat.speed_km_s.toFixed(2)} km/s`;
    if (state.tab === "tracker") drawTracker();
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
    if (tab === "tracker") loadWorld().then(() => drawTracker()).catch(() => {});
    if (["tracker", "sky", "passes", "rf"].includes(tab)) loadMission();
    if (tab === "passes" && state.mission) renderPasses();
    window.dispatchEvent(new CustomEvent("satlink:tab", { detail: tab }));
    window.scrollTo({ top: 0 });
  }

  function calculateRf() {
    const form = $("#rf-form");
    if (!form.reportValidity()) return;
    const requestId = ++state.rfRequest;
    state.rfController?.abort();
    const controller = new AbortController();
    state.rfController = controller;
    const button = $("#rf-calculate");
    button.disabled = true;
    $("#rf-status").textContent = "Calculando geometría orbital y balance…";
    const params = new URLSearchParams({
      group: state.group, name: state.name, lat: $("#latitude").value, lon: $("#longitude").value,
      alt: $("#altitude").value, frequency_mhz: $("#rf-frequency").value,
      tx_power_dbw: $("#rf-tx-power").value, tx_gain_dbi: $("#rf-tx-gain").value,
      tx_losses_db: $("#rf-tx-losses").value, rx_gain_dbi: $("#rf-rx-gain").value,
      noise_temp_k: $("#rf-noise-temp").value, bandwidth_hz: $("#rf-bandwidth").value,
      required_ebn0_db: $("#rf-required-ebn0").value,
    });
    api(`/api/link-budget?${params}`, { signal: controller.signal }).then((result) => {
      if (requestId !== state.rfRequest) return;
      const db = (value) => `${Number(value).toFixed(2)} dB`;
      $("#rf-range").textContent = `${Number(result.range_km).toLocaleString("es-ES", { maximumFractionDigits: 2 })} km`;
      $("#rf-fspl").textContent = db(result.fspl_db);
      $("#rf-power").textContent = `${Number(result.received_power_dbw).toFixed(2)} dBW`;
      $("#rf-cn").textContent = db(result.cn_ratio_db);
      $("#rf-ebn0").textContent = db(result.ebn0_db);
      $("#rf-doppler").textContent = `${Number(result.doppler_hz).toFixed(1)} Hz`;
      const margin = $("#rf-margin-card");
      margin.classList.toggle("link-ok", result.visible && result.link_margin_db >= 0);
      margin.classList.toggle("link-low", !result.visible || result.link_margin_db < 0);
      $("#rf-margin").textContent = db(result.link_margin_db);
      $("#rf-margin-note").textContent = !result.visible ? `Satélite bajo el horizonte (${Number(result.elevation_deg).toFixed(1)}°)`
        : result.link_margin_db >= 0 ? `Enlace viable · elevación ${Number(result.elevation_deg).toFixed(1)}°`
          : `Margen insuficiente · elevación ${Number(result.elevation_deg).toFixed(1)}°`;
      $("#rf-status").textContent = "Estimación actualizada con la posición del satélite en este instante.";
    }).catch((error) => {
      if (error.name !== "AbortError" && requestId === state.rfRequest) $("#rf-status").textContent = `No se pudo calcular el enlace: ${error.message}`;
    }).finally(() => {
      if (requestId === state.rfRequest) button.disabled = false;
    });
  }

  async function loadWorld() {
    if (!state.world) state.world = await api("/assets/world_110m_admin_0_countries.geojson");
    return state.world;
  }

  function mapProjection(lon, lat) {
    const m = state.map;
    return [m.ox + ((lon + 180) / 360) * 1080 * m.scale, m.oy + ((90 - lat) / 180) * 540 * m.scale];
  }

  function drawTrackerBase(ctx, width, height) {
    const m = state.map;
    m.width = width; m.height = height;
    m.scale = Math.min(width / 1080, height / 540);
    m.ox = (width - 1080 * m.scale) / 2;
    m.oy = (height - 540 * m.scale) / 2;
    ctx.fillStyle = "#0a0a0c";
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.scale(m.zoom, m.zoom);
    ctx.strokeStyle = "rgba(244,242,236,.06)";
    ctx.lineWidth = 1 / m.zoom;
    ctx.beginPath();
    for (let lon = -180; lon <= 180; lon += 30) { const [x] = mapProjection(lon, 0); ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let lat = -90; lat <= 90; lat += 30) { const [, y] = mapProjection(0, lat); ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
    if (state.world) {
      ctx.beginPath();
      for (const feature of state.world.features || []) {
        const geometry = feature.geometry;
        if (!geometry) continue;
        const polygons = geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates || [];
        const rings = geometry.type === "Polygon" ? polygons : polygons.flatMap((polygon) => polygon);
        for (const ring of rings) {
          if (!ring.length) continue;
          ring.forEach(([lon, lat], index) => { const [x, y] = mapProjection(lon, lat); index ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
          ctx.closePath();
        }
      }
      ctx.fillStyle = "#17181b"; ctx.fill("evenodd");
      ctx.strokeStyle = "rgba(244,242,236,.2)"; ctx.lineWidth = .65 / m.zoom; ctx.stroke();
    }
    ctx.restore();
  }

  function clampMap() {
    const m = state.map, mapW = 1080 * m.scale, mapH = 540 * m.scale;
    const minX = m.width - (m.ox + mapW) * m.zoom, maxX = -m.ox * m.zoom;
    const minY = m.height - (m.oy + mapH) * m.zoom, maxY = -m.oy * m.zoom;
    m.x = mapW * m.zoom <= m.width ? (m.width - mapW * m.zoom) / 2 - m.ox * m.zoom : Math.max(minX, Math.min(maxX, m.x));
    m.y = mapH * m.zoom <= m.height ? (m.height - mapH * m.zoom) / 2 - m.oy * m.zoom : Math.max(minY, Math.min(maxY, m.y));
  }

  function drawTracker() {
    if (!state.mission?.track || !state.world) return;
    const canvas = $("#tracker-canvas"), stage = $("#tracker-stage"), rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTrackerBase(ctx, width, height);
    const m = state.map, track = state.mission.track;
    clampMap();
    ctx.save(); ctx.translate(m.x, m.y); ctx.scale(m.zoom, m.zoom);
    ctx.beginPath(); let drawing = false, previous = null;
    for (const point of track) {
      if (previous !== null && Math.abs(point.longitude - previous) > 180) drawing = false;
      const [x, y] = mapProjection(point.longitude, point.latitude);
      if (drawing) ctx.lineTo(x, y); else { ctx.moveTo(x, y); drawing = true; }
      previous = point.longitude;
    }
    ctx.strokeStyle = "#D7FF8A"; ctx.lineWidth = 2.5 / m.zoom; ctx.shadowColor = "rgba(215,255,138,.5)"; ctx.shadowBlur = 7 / m.zoom; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(); ctx.shadowBlur = 0;
    const station = mapProjection(Number($("#longitude").value), Number($("#latitude").value));
    ctx.fillStyle = "#FFB86B"; ctx.shadowColor = "rgba(255,184,107,.7)"; ctx.shadowBlur = 9 / m.zoom; ctx.beginPath(); ctx.arc(station[0], station[1], 5 / m.zoom, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    const now = Date.now(); let left = track[0], right = track.at(-1);
    for (let i = 1; i < track.length; i++) { if (track[i].timestamp >= now) { left = track[i - 1]; right = track[i]; break; } }
    const fraction = Math.max(0, Math.min(1, (now - left.timestamp) / Math.max(1, right.timestamp - left.timestamp)));
    let lonDelta = right.longitude - left.longitude;
    if (lonDelta > 180) lonDelta -= 360; if (lonDelta < -180) lonDelta += 360;
    let satLon = left.longitude + lonDelta * fraction;
    if (satLon > 180) satLon -= 360; if (satLon < -180) satLon += 360;
    const sat = mapProjection(satLon, left.latitude + (right.latitude - left.latitude) * fraction);
    ctx.fillStyle = "rgba(215,255,138,.22)"; ctx.shadowColor = "#D7FF8A"; ctx.shadowBlur = 14 / m.zoom; ctx.beginPath(); ctx.arc(sat[0], sat[1], 9 / m.zoom, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.moveTo(sat[0], sat[1] - 6 / m.zoom); ctx.lineTo(sat[0] + 6 / m.zoom, sat[1]); ctx.lineTo(sat[0], sat[1] + 6 / m.zoom); ctx.lineTo(sat[0] - 6 / m.zoom, sat[1]); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
    ctx.restore();
    ctx.fillStyle = "rgba(14,14,16,.9)"; ctx.fillRect(14, 14, 246, 82); ctx.strokeStyle = "#3A3A40"; ctx.strokeRect(14, 14, 246, 82);
    ctx.font = "400 10px 'JetBrains Mono',monospace"; const legend = [["#D7FF8A", "GROUND TRACK"], ["#ffffff", `SATELLITE - ${state.name}`], ["#FFB86B", "GROUND STATION"]];
    legend.forEach(([color, label], index) => { const y = 38 + index * 24; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(26, y - 4, 3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#F4F2EC"; ctx.fillText(label, 36, y); });
  }

  function resizeTracker() { if (state.tab === "tracker") drawTracker(); }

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
      try { await loadCatalog(); setTab("tracker"); }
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
    $("#rf-form").addEventListener("submit", (event) => { event.preventDefault(); calculateRf(); });
    $("#rf-form").addEventListener("input", () => {
      window.clearTimeout(state.rfTimer);
      state.rfTimer = window.setTimeout(calculateRf, 450);
    });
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
    $("#tracker-canvas").addEventListener("wheel", (event) => {
      event.preventDefault();
      const bounds = event.currentTarget.getBoundingClientRect(), x = event.clientX - bounds.left, y = event.clientY - bounds.top, m = state.map;
      const nextZoom = Math.max(1, Math.min(8, m.zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
      if (nextZoom === 1) { m.zoom = 1; m.x = 0; m.y = 0; }
      else { m.x = x - (x - m.x) * (nextZoom / m.zoom); m.y = y - (y - m.y) * (nextZoom / m.zoom); m.zoom = nextZoom; clampMap(); }
      drawTracker();
    }, { passive: false });
    window.addEventListener("resize", resizeTracker);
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
  window.setInterval(() => {
    if (document.hidden) return;
    if (state.tab === "tracker") loadMission();
  }, 10000);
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

(() => {
  const $ = (selector) => document.querySelector(selector);
  const stage = $("#radar-stage"), mapElement = $("#radar-map");
  if (!stage || !mapElement) return;

  // The map is rendered on the GPU by MapLibre GL (self-hosted, loaded only when Sat-Radar opens).
  // Satellites are one GeoJSON circle layer: panning and zooming never redraw them point by point in JS.
  const LIB_VERSION = "5.24.2";
  const colors = { stations: "#D7FF8A", starlink: "#8E8C86", geo: "#F4F2EC", active: "#6D6C66" };
  const groups = Object.keys(colors);
  const groupNames = { stations: "GRUPO ESTACIONES", starlink: "STARLINK", geo: "ÓRBITA GEO", active: "SATÉLITE ACTIVO" };
  const maxZoom = 14;
  const detailTilesFromZoom = 3.5;
  const tileUrls = ["a", "b", "c"].map((host) => `https://${host}.tile.opentopomap.org/{z}/{x}/{y}.png`);
  const viewParams = new URLSearchParams(window.location.search);
  const initialCenter = viewParams.get("radarCenter")?.split(",").map(Number);
  const initialZoom = Number(viewParams.get("radarZoom"));
  const emptyCollection = { type: "FeatureCollection", features: [] };

  const radar = {
    active: false, visibleGroups: new Set(groups), satellites: [], byId: new Map(), filtered: [], searchOpen: false,
    sourceNote: "", selectedId: null, selectionDismissed: false, track: null, trackAt: 0, trackController: null,
    request: null, serial: 0, timer: 0, ringFrame: 0, selectedMotion: null, searchTimer: 0,
    map: null, mapLoaded: false, dataError: false, baseZoom: 1, dragging: false, hoverFrame: 0, hoverEvent: null,
  };
  let loadingStartedAt = 0, hideLoadingTimer = 0, showLoadingTimer = 0, libPromise = null, mapPromise = null, prefetched = null;

  function status(message) { $("#radar-status").textContent = message; }
  // The loader only appears if loading takes noticeably long, so a warm start never flashes it.
  function setInitialLoading(visible, detail) {
    const loader = $("#radar-loading");
    if (!loader) return;
    if (detail) $("#radar-loading-detail").textContent = detail;
    if (visible) {
      window.clearTimeout(hideLoadingTimer);
      hideLoadingTimer = 0;
      if (!loader.hidden || showLoadingTimer) return;
      showLoadingTimer = window.setTimeout(() => { showLoadingTimer = 0; loadingStartedAt = performance.now(); loader.hidden = false; }, 150);
    } else {
      window.clearTimeout(showLoadingTimer);
      showLoadingTimer = 0;
      if (loader.hidden || hideLoadingTimer) return;
      hideLoadingTimer = window.setTimeout(() => { loader.hidden = true; loadingStartedAt = 0; hideLoadingTimer = 0; }, Math.max(0, 350 - (performance.now() - loadingStartedAt)));
    }
  }
  function format(value, digits = 1) { return Number(value).toLocaleString("es-ES", { minimumFractionDigits: digits, maximumFractionDigits: digits }); }
  function selectedSatellite() { return radar.byId.get(radar.selectedId); }
  function visibleSatellites() { return radar.satellites.filter((satellite) => radar.visibleGroups.has(satellite.group)); }

  // ---- Loading: library and data start in parallel, and can be warmed before the tab is opened ----

  function loadLibrary() {
    if (window.maplibregl) return Promise.resolve();
    if (libPromise) return libPromise;
    libPromise = new Promise((resolve, reject) => {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = `/vendor/maplibre/maplibre-gl.css?v=${LIB_VERSION}`;
      document.head.append(css);
      const script = document.createElement("script");
      script.src = `/vendor/maplibre/maplibre-gl.js?v=${LIB_VERSION}`;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => { libPromise = null; reject(new Error("No se pudo cargar el motor del mapa")); };
      document.head.append(script);
    });
    return libPromise;
  }

  async function requestRadar(signal) {
    const response = await fetch("/api/radar?group=all", { signal });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || `Error ${response.status}`);
    // Age of the positions as the CDN sees it (response Date vs generation time), independent of the visitor's clock.
    const served = Date.parse(response.headers.get("date") || ""), generated = Date.parse(result.generated_at);
    result.ageMs = Number.isFinite(served) && Number.isFinite(generated) ? Math.max(0, served - generated) : 0;
    return result;
  }

  function prefetchData() {
    if (prefetched && Date.now() - prefetched.at < 8000) return;
    const promise = requestRadar();
    promise.catch(() => { if (prefetched?.promise === promise) prefetched = null; });
    prefetched = { at: Date.now(), promise };
  }

  // Intent (hover/focus/touch on the tab): fetch and run the map engine, and request positions.
  function warm() {
    loadLibrary().catch(() => {});
    prefetchData();
  }

  // Idle after the page loads: only fill the HTTP cache (no script execution), so the home view is never slowed down.
  function warmWhenIdle() {
    if (navigator.connection?.saveData) return;
    const run = () => {
      for (const url of [`/vendor/maplibre/maplibre-gl.js?v=${LIB_VERSION}`, `/vendor/maplibre/maplibre-gl.css?v=${LIB_VERSION}`, "/assets/world_110m_slim.geojson"]) {
        fetch(url, { priority: "low" }).catch(() => {});
      }
      if (!document.hidden) prefetchData();
    };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 5000 });
    else window.setTimeout(run, 2500);
  }

  function parseSatellites(result) {
    const fields = result.fields || [], index = Object.fromEntries(fields.map((name, i) => [name, i]));
    const satellites = [], byId = new Map();
    for (const row of result.rows || []) {
      const satellite = {
        id: row[index.id], name: row[index.name], group: row[index.group],
        latitude: row[index.latitude], longitude: row[index.longitude], altitude_km: row[index.altitude_km],
        speed_km_s: row[index.speed_km_s], inclination_deg: row[index.inclination_deg],
        period_min: row[index.period_min], tle_age_days: row[index.tle_age_days],
      };
      satellite.feature = {
        type: "Feature", id: satellite.id,
        geometry: { type: "Point", coordinates: [satellite.longitude, satellite.latitude] },
        properties: { id: satellite.id, g: satellite.group },
      };
      satellites.push(satellite);
      byId.set(satellite.id, satellite);
    }
    return { satellites, byId };
  }

  // ---- Map ----

  function minimumZoom() { return Math.max(0, Math.log2((mapElement.clientHeight || 512) / 512)); }
  function updateZoomLabel() {
    if (!radar.map) return;
    const factor = 2 ** (radar.map.getZoom() - radar.baseZoom);
    $("#radar-zoom-label").textContent = `${format(factor, factor < 10 ? 1 : 0)}×`;
  }
  function updateLatitudeLabels() {
    if (!radar.map) return;
    const height = mapElement.clientHeight;
    stage.querySelectorAll(".radar-map-side span").forEach((label, index) => {
      const latitude = Math.max(-90, Math.min(90, radar.map.unproject([0, height * index / 2]).lat));
      label.textContent = `${format(Math.abs(latitude), 1)}° ${latitude < 0 ? "S" : "N"}`;
    });
  }

  // The world repeats horizontally; pick the copy of a point closest to a reference x.
  function screenPoint(longitude, latitude, referenceX = mapElement.clientWidth / 2) {
    const point = radar.map.project([longitude, latitude]);
    const worldWidth = 512 * 2 ** radar.map.getZoom();
    return [point.x + Math.round((referenceX - point.x) / worldWidth) * worldWidth, point.y];
  }

  function graticule() {
    const lines = [];
    for (let longitude = -180; longitude <= 180; longitude += 30) lines.push([[longitude, -85], [longitude, 85]]);
    for (let latitude = -60; latitude <= 60; latitude += 30) lines.push([[-180, latitude], [180, latitude]]);
    return { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: lines } };
  }

  function mapStyle() {
    const prominent = (a, b) => ["match", ["get", "g"], ["stations", "geo"], a, b];
    return {
      version: 8,
      sources: {
        graticule: { type: "geojson", data: graticule() },
        land: { type: "geojson", data: "/assets/world_110m_slim.geojson", tolerance: 0.6 },
        detail: { type: "raster", tiles: tileUrls, tileSize: 256, maxzoom: 17, minzoom: 0 },
        sats: { type: "geojson", data: emptyCollection, buffer: 8, tolerance: 0 },
        track: { type: "geojson", data: emptyCollection },
      },
      layers: [
        { id: "graticule", type: "line", source: "graticule", paint: { "line-color": "rgba(244,242,236,.06)", "line-width": 1 } },
        { id: "land-fill", type: "fill", source: "land", paint: { "fill-color": "#19191c" } },
        { id: "land-line", type: "line", source: "land", paint: { "line-color": "rgba(244,242,236,.22)", "line-width": 0.7 } },
        // Detailed tiles only appear once zoomed in, so the world view needs no tile requests at all.
        {
          id: "detail", type: "raster", source: "detail", minzoom: detailTilesFromZoom,
          paint: {
            "raster-opacity": ["interpolate", ["linear"], ["zoom"], detailTilesFromZoom, 0, detailTilesFromZoom + 1.8, 1],
            "raster-saturation": -1, "raster-brightness-max": 0.42, "raster-contrast": 0.25, "raster-fade-duration": 150,
          },
        },
        {
          id: "track", type: "line", source: "track", layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "rgba(215,255,138,.78)", "line-width": 1.5, "line-dasharray": [3, 3] },
        },
        {
          id: "sats", type: "circle", source: "sats",
          layout: { "circle-sort-key": ["match", ["get", "g"], "stations", 3, "geo", 2, "starlink", 1, 0] },
          paint: {
            // Over the detailed terrain the grey groups get brighter, opaque and outlined so they stay readable.
            "circle-color": ["interpolate", ["linear"], ["zoom"],
              4, ["match", ["get", "g"], "stations", colors.stations, "starlink", colors.starlink, "geo", colors.geo, colors.active],
              7, ["match", ["get", "g"], "stations", colors.stations, "starlink", "#CFCCC2", "geo", colors.geo, "#B4B2A9"]],
            "circle-opacity": ["interpolate", ["linear"], ["zoom"],
              4, ["match", ["get", "g"], "stations", 1, "geo", 0.7, "starlink", 0.55, 0.5],
              7, ["match", ["get", "g"], "stations", 1, "geo", 1, 0.95]],
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, prominent(2, 0.9), 3, prominent(3, 1.3), 6, prominent(4.4, 2.6), 10, prominent(5.4, 3.6)],
"circle-stroke-color": "rgba(6,6,8,.85)",
            "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 4, 0, 6, 1.1],
          },
        },
      ],
    };
  }

  function ensureMap() {
    if (mapPromise) return mapPromise;
    mapPromise = loadLibrary().then(() => {
      const narrow = mapElement.clientWidth < 680;
      radar.baseZoom = minimumZoom();
      let zoom = radar.baseZoom + (narrow ? Math.log2(1.55) : 0), center = [0, 15];
      if (initialCenter?.length === 2 && initialCenter.every(Number.isFinite)
          && Math.abs(initialCenter[0]) <= 85 && Math.abs(initialCenter[1]) <= 180) {
        zoom = radar.baseZoom + Math.log2(Number.isFinite(initialZoom) && initialZoom > 1 ? Math.min(256, initialZoom) : 16);
        center = [initialCenter[1], initialCenter[0]];
      }
      const map = new window.maplibregl.Map({
        container: mapElement, style: mapStyle(), center, zoom: Math.min(maxZoom, zoom),
        minZoom: radar.baseZoom, maxZoom, attributionControl: false, renderWorldCopies: true,
        dragRotate: false, pitchWithRotate: false, touchPitch: false, maxTileCacheSize: 48,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      radar.map = map;
      map.on("load", () => {
        radar.mapLoaded = true; applyData(); applyTrack();
        if (!radar.dataError || radar.satellites.length) setInitialLoading(false);
      });
      map.on("move", () => { updateLatitudeLabels(); placeSelectedRing(); });
      map.on("zoom", updateZoomLabel);
      map.on("dragstart", () => { radar.dragging = true; $("#radar-hover").hidden = true; });
      map.on("dragend", () => { radar.dragging = false; });
      map.on("mousemove", (event) => { radar.hoverEvent = event; if (!radar.hoverFrame) radar.hoverFrame = requestAnimationFrame(onHover); });
      map.on("mouseout", () => { $("#radar-hover").hidden = true; });
      map.on("click", (event) => {
        const satellite = pickSatellite(event.point);
        if (satellite) selectSatellite(satellite);
      });
      map.on("error", (event) => {
        // A blocked or slow tile server only costs the detail layer; the world view is local.
        if (event?.sourceId === "detail") return;
        console.warn("Sat-Radar:", event?.error?.message || event);
      });
      updateZoomLabel();
      updateLatitudeLabels();
      return map;
    });
    mapPromise.catch((error) => { mapPromise = null; status(`${error.message}. Reintentando al volver a abrir Sat-Radar.`); });
    return mapPromise;
  }

  function applyData() {
    if (!radar.mapLoaded) return;
    radar.map.getSource("sats").setData({ type: "FeatureCollection", features: radar.filtered.map((satellite) => satellite.feature) });
  }

  function applyTrack() {
    if (!radar.mapLoaded) return;
    const coordinates = [];
    let offset = 0, previous = null;
    // Unwrap longitudes so a pass across the antimeridian is one continuous line.
    for (const point of radar.track || []) {
      let longitude = point.longitude + offset;
      if (previous !== null) {
        const delta = longitude - previous;
        if (delta > 180) { offset -= 360; longitude -= 360; }
        else if (delta < -180) { offset += 360; longitude += 360; }
      }
      coordinates.push([longitude, point.latitude]);
      previous = longitude;
    }
    radar.map.getSource("track").setData(coordinates.length > 1
      ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } }
      : emptyCollection);
  }

  function pickSatellite(point) {
    const reach = 7;
    const features = radar.map.queryRenderedFeatures([[point.x - reach, point.y - reach], [point.x + reach, point.y + reach]], { layers: ["sats"] });
    let best = null, distance = reach * reach + 1;
    for (const feature of features) {
      const [longitude, latitude] = feature.geometry.coordinates;
      const [x, y] = screenPoint(longitude, latitude, point.x);
      const squared = (x - point.x) ** 2 + (y - point.y) ** 2;
      if (squared < distance) { best = feature; distance = squared; }
    }
    return best ? radar.byId.get(best.properties.id) || null : null;
  }

  function onHover() {
    radar.hoverFrame = 0;
    const event = radar.hoverEvent;
    if (!event || !radar.active || radar.dragging || !radar.map) return;
    const { x, y } = event.point, hover = $("#radar-hover");
    const { lat, lng } = event.lngLat.wrap();
    $("#radar-coordinates").textContent = `${format(lat, 2)}° / ${format(lng, 2)}°`;
    const satellite = pickSatellite(event.point);
    radar.map.getCanvas().style.cursor = satellite ? "pointer" : "";
    hover.hidden = !satellite;
    if (!satellite) return;
    const label = document.createElement("strong"), meta = document.createElement("small");
    label.textContent = satellite.name;
    meta.textContent = `NORAD ${satellite.id} · ${format(satellite.altitude_km, 0)} km`;
    hover.replaceChildren(label, meta);
    hover.style.left = `${Math.min(x, mapElement.clientWidth - 225)}px`;
    hover.style.top = `${Math.max(y, 55)}px`;
  }

  // ---- Selected satellite: a DOM ring glides between the 15 s position updates ----

  function selectedPosition(now = performance.now()) {
    const motion = radar.selectedMotion;
    if (!motion) return null;
    const progress = Math.min(1, Math.max(0, (now - motion.start) / motion.duration));
    const longitudeDelta = ((motion.toLon - motion.fromLon + 540) % 360) - 180;
    const longitude = ((motion.fromLon + longitudeDelta * progress + 540) % 360) - 180;
    return { latitude: motion.fromLat + (motion.toLat - motion.fromLat) * progress, longitude };
  }
  function placeSelectedRing(now) {
    const ring = $("#radar-selected-ring"), position = radar.selectedId && radar.map ? selectedPosition(now) : null;
    if (!position) { ring.hidden = true; return; }
    const [x, y] = screenPoint(position.longitude, position.latitude);
    const visible = x >= -35 && x <= mapElement.clientWidth + 35 && y >= -35 && y <= mapElement.clientHeight + 35;
    if (ring.hidden === visible) ring.hidden = !visible;
    if (visible) { ring.style.left = `${x}px`; ring.style.top = `${y}px`; }
  }
  function animateSelectedRing(now) {
    radar.ringFrame = 0;
    if (!radar.active || !radar.selectedId) return;
    placeSelectedRing(now);
    if (radar.selectedMotion && now - radar.selectedMotion.start < radar.selectedMotion.duration) {
      radar.ringFrame = requestAnimationFrame(animateSelectedRing);
    }
  }
  function startSelectedRing() {
    if (radar.active && !radar.ringFrame) radar.ringFrame = requestAnimationFrame(animateSelectedRing);
  }

  // ---- Groups, search and selection ----

  function syncGroups() {
    document.querySelectorAll("[data-radar-group]").forEach((button) => {
      const group = button.dataset.radarGroup;
      const active = group === "all" ? radar.visibleGroups.size === groups.length : radar.visibleGroups.has(group);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelectorAll("[data-radar-legend]").forEach((item) => {
      item.classList.toggle("is-off", !radar.visibleGroups.has(item.dataset.radarLegend));
    });
  }

  function updateVisibility() {
    const visible = visibleSatellites();
    $("#radar-total").textContent = visible.length.toLocaleString("es-ES");
    $("#radar-empty").hidden = radar.visibleGroups.size > 0;
    const selected = radar.selectionDismissed ? null : (
      visible.find((satellite) => satellite.id === radar.selectedId)
      || visible.find((satellite) => satellite.id === 25544)
      || visible[0]
    );
    if (selected) selectSatellite(selected);
    else clearSelection();
    $("#radar-hover").hidden = true;
    renderResults();
    if (!$("#radar-search").value.trim()) status(`${visible.length.toLocaleString("es-ES")} visibles de ${radar.satellites.length.toLocaleString("es-ES")} posiciones calculadas · próxima actualización en 10 s${radar.sourceNote}`);
  }

  function renderDetail() {
    const satellite = selectedSatellite(), detail = $("#radar-detail");
    detail.hidden = !satellite;
    if (!satellite) return;
    $("#radar-detail-group").textContent = groupNames[satellite.group] || groupNames.active;
    $("#radar-detail-name").textContent = satellite.name;
    $("#radar-detail-id").textContent = `NORAD ${satellite.id} · TLE ${format(satellite.tle_age_days)} DÍAS`;
    $("#radar-detail-lat").textContent = `${format(satellite.latitude, 3)}°`;
    $("#radar-detail-lon").textContent = `${format(satellite.longitude, 3)}°`;
    $("#radar-detail-alt").textContent = `${format(satellite.altitude_km, 0)} km`;
    $("#radar-detail-speed").textContent = `${format(satellite.speed_km_s, 2)} km/s`;
    $("#radar-detail-inc").textContent = `${format(satellite.inclination_deg)}°`;
    $("#radar-detail-period").textContent = satellite.period_min ? `${format(satellite.period_min)} min` : "—";
  }

  function clearSelection() {
    radar.trackController?.abort();
    radar.track = null;
    radar.trackAt = 0;
    radar.selectedId = null;
    radar.selectedMotion = null;
    if (radar.ringFrame) cancelAnimationFrame(radar.ringFrame);
    radar.ringFrame = 0;
    renderDetail();
    $("#radar-selected-ring").hidden = true;
    applyTrack();
  }

  async function loadTrack(satellite) {
    radar.trackController?.abort();
    const controller = new AbortController();
    radar.trackController = controller;
    radar.track = null;
    applyTrack();
    const params = new URLSearchParams({ group: satellite.group, name: satellite.name, include_track: "true" });
    try {
      const response = await fetch(`/api/mission?${params}`, { signal: controller.signal });
      if (!response.ok) return;
      const mission = await response.json();
      if (radar.selectedId !== satellite.id || controller.signal.aborted) return;
      radar.track = mission.track || null;
      radar.trackAt = Date.now();
      applyTrack();
    } catch (error) { if (error.name !== "AbortError") { radar.track = null; applyTrack(); } }
  }

  function selectSatellite(satellite, { center = false } = {}) {
    if (!satellite) return;
    radar.selectionDismissed = false;
    const changed = radar.selectedId !== satellite.id;
    radar.selectedId = satellite.id;
    if (changed || !radar.selectedMotion) {
      radar.selectedMotion = { fromLat: satellite.latitude, fromLon: satellite.longitude, toLat: satellite.latitude, toLon: satellite.longitude, start: performance.now(), duration: 10000 };
    }
    if (center && radar.map) {
      radar.map.easeTo({ center: [satellite.longitude, satellite.latitude], offset: [-mapElement.clientWidth * .08, 0], duration: 700 });
    }
    renderDetail();
    placeSelectedRing();
    startSelectedRing();
    if (changed || Date.now() - radar.trackAt > 5 * 60 * 1000) loadTrack(satellite);
  }

  function renderResults() {
    const query = $("#radar-search").value.trim().toLocaleLowerCase("es-ES");
    const visible = visibleSatellites();
    radar.filtered = query ? visible.filter((satellite) => satellite.name.toLocaleLowerCase("es-ES").includes(query) || String(satellite.id).includes(query)) : visible;
    const results = $("#radar-results");
    results.hidden = !query || !radar.searchOpen;
    if (query) {
      const buttons = radar.filtered.slice(0, 8).map((satellite) => {
        const button = document.createElement("button");
        button.type = "button"; button.className = "radar-result";
        const name = document.createElement("strong"), id = document.createElement("small");
        name.textContent = satellite.name; id.textContent = `#${satellite.id}`;
        button.append(name, id);
        button.addEventListener("click", () => {
          selectSatellite(satellite, { center: true });
          radar.searchOpen = false;
          results.hidden = true;
          $("#radar-search").blur();
        });
        return button;
      });
      if (buttons.length) results.replaceChildren(...buttons);
      else {
        const empty = document.createElement("p");
        empty.className = "radar-no-results";
        empty.textContent = "Sin coincidencias en los grupos visibles.";
        results.replaceChildren(empty);
      }
    }
    applyData();
    if (query) status(`${format(radar.filtered.length, 0)} coincidencias en el catálogo.`);
  }

  // ---- Live data ----

  async function refresh() {
    if (!radar.active) return;
    window.clearTimeout(radar.timer);
    radar.request?.abort();
    const controller = new AbortController(), serial = ++radar.serial;
    radar.request = controller;
    if (!radar.satellites.length) status("Sincronizando posiciones orbitales…");
    let nextDelay = 15000;
    try {
      const reusable = prefetched && Date.now() - prefetched.at < 30000 ? prefetched : null;
      prefetched = null;
      const result = await (reusable ? reusable.promise : requestRadar(controller.signal));
      // A cached or prefetched copy can already be old: show it now, then refresh sooner.
      const age = result.ageMs + (reusable ? Date.now() - reusable.at : 0);
      nextDelay = Math.min(15000, Math.max(1500, 15000 - age));
      if (serial !== radar.serial || !radar.active) return;
      const previousPosition = selectedPosition();
      const parsed = parseSatellites(result);
      radar.satellites = parsed.satellites;
      radar.byId = parsed.byId;
      const updatedSelection = selectedSatellite();
      if (updatedSelection && previousPosition) {
        radar.selectedMotion = {
          fromLat: previousPosition.latitude, fromLon: previousPosition.longitude,
          toLat: updatedSelection.latitude, toLon: updatedSelection.longitude,
          start: performance.now(), duration: 15000,
        };
      }
      $("#radar-timestamp").textContent = `${new Date(result.generated_at).toISOString().slice(11, 19)} UTC · ACTUALIZADO`;
      const unavailable = result.unavailable_groups?.length ? ` · grupos no disponibles: ${result.unavailable_groups.join(", ")}` : "";
      const stale = result.stale ? " · TLE de respaldo: precisión reducida" : "";
      radar.sourceNote = `${stale}${unavailable}`;
      radar.dataError = false;
      updateVisibility();
      if (radar.mapLoaded) setInitialLoading(false);
    } catch (error) {
      if (error.name !== "AbortError" && serial === radar.serial) {
        status(`No se pudieron actualizar las posiciones: ${error.message}. Reintentando…`);
        if (!radar.satellites.length) { radar.dataError = true; setInitialLoading(true, "Sin respuesta orbital · reintentando conexión"); }
      }
    } finally {
      if (serial === radar.serial && radar.active) radar.timer = window.setTimeout(refresh, nextDelay);
    }
  }

  function activate() {
    if (radar.active) return;
    radar.active = true;
    if (!radar.mapLoaded) setInitialLoading(true, "Cargando el mapa");
    warm();
    ensureMap().then((map) => requestAnimationFrame(() => { map.resize(); map.setMinZoom(minimumZoom()); updateLatitudeLabels(); startSelectedRing(); })).catch(() => {});
    refresh();
  }

  function deactivate() {
    radar.active = false;
    window.clearTimeout(radar.timer);
    radar.request?.abort();
    radar.trackController?.abort();
    if (radar.ringFrame) cancelAnimationFrame(radar.ringFrame);
    radar.ringFrame = 0;
    $("#radar-hover").hidden = true;
  }

  // ---- Controls ----

  function resize() {
    if (!radar.active || !radar.map || !mapElement.clientWidth || !mapElement.clientHeight) return;
    radar.map.resize();
    radar.map.setMinZoom(minimumZoom());
    updateLatitudeLabels();
  }

  $("#radar-zoom-in").addEventListener("click", () => radar.map?.zoomTo(radar.map.getZoom() + 1, { duration: 280 }));
  $("#radar-zoom-out").addEventListener("click", () => radar.map?.zoomTo(radar.map.getZoom() - 1, { duration: 280 }));
  $("#radar-reset").addEventListener("click", () => {
    if (!radar.map) return;
    const narrow = mapElement.clientWidth < 680;
    radar.map.easeTo({ center: [0, 15], zoom: radar.baseZoom + (narrow ? Math.log2(1.55) : 0), duration: 600 });
  });
  $("#radar-search").addEventListener("focus", () => { radar.searchOpen = true; renderResults(); });
  $("#radar-search").addEventListener("input", () => {
    radar.searchOpen = true;
    window.clearTimeout(radar.searchTimer);
    radar.searchTimer = window.setTimeout(renderResults, 120);
  });
  $("#radar-search").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      window.clearTimeout(radar.searchTimer);
      renderResults();
      if (radar.filtered[0]) {
        event.preventDefault(); selectSatellite(radar.filtered[0], { center: true });
        radar.searchOpen = false; $("#radar-results").hidden = true; event.currentTarget.blur();
      }
    }
    if (event.key === "Escape") { event.currentTarget.value = ""; renderResults(); }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".radar-search-wrap")) {
      radar.searchOpen = false;
      $("#radar-results").hidden = true;
    }
  });
  window.addEventListener("keydown", (event) => {
    if (radar.active && event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) {
      event.preventDefault(); $("#radar-search").focus();
    }
  });
  document.querySelectorAll("[data-radar-group]").forEach((button) => button.addEventListener("click", () => {
    const group = button.dataset.radarGroup;
    if (group === "all") radar.visibleGroups = new Set(groups);
    else if (radar.visibleGroups.has(group)) radar.visibleGroups.delete(group);
    else radar.visibleGroups.add(group);
    syncGroups();
    updateVisibility();
  }));
  $("#radar-close-detail").addEventListener("click", () => {
    radar.selectionDismissed = true;
    clearSelection();
  });
  $("#radar-open-satellite").addEventListener("click", () => {
    const satellite = selectedSatellite();
    if (satellite) window.dispatchEvent(new CustomEvent("satlink:open-satellite", { detail: { group: satellite.group, name: satellite.name } }));
  });
  // Start fetching the library and the positions as soon as the visitor shows intent to open Sat-Radar.
  const radarTab = $("#tab-radar");
  if (radarTab) ["pointerenter", "focus", "touchstart"].forEach((type) => radarTab.addEventListener(type, warm, { once: true, passive: true }));
  warmWhenIdle();
  new ResizeObserver(resize).observe(stage);
  window.SatRadar = { activate, deactivate, warm };
  if (document.body.classList.contains("radar-mode") && !$("#radar-view").hidden) activate();
})();

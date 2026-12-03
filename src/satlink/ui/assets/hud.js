/* HUD: reloj UTC, cuenta atrás en vivo y botón de ubicación. */
(() => {
  const $ = id => document.getElementById(id);
  const p2 = n => String(n).padStart(2, '0');
  const hhmm = ms => { const d = new Date(ms); return p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ' UTC'; };
  $('v-sat').textContent = data.satellite; $('v-sat').title = data.satellite;
  $('v-gs').textContent = data.station;

  function tick() {
    const now = Date.now(), d = new Date(now);
    $('v-clock').textContent = p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()) + ' UTC';
    const next = data.passes.find(p => p[1] > now);
    let label = 'PRÓXIMO PASE', value = 'SIN PASES';
    if (next && now < next[0]) {
      const s = Math.floor((next[0] - now) / 1000), days = Math.floor(s / 86400), r = s % 86400;
      label = 'AOS EN (' + hhmm(next[0]) + ')';
      value = 'T- ' + (days ? days + 'd ' : '') + p2(Math.floor(r / 3600)) + ':' + p2(Math.floor(r % 3600 / 60)) + ':' + p2(r % 60);
    } else if (next) {
      const s = Math.max(0, Math.floor((next[1] - now) / 1000));
      label = 'LOS EN (' + hhmm(next[1]) + ')';
      value = 'PASE ACTIVO ' + p2(Math.floor(s / 60)) + 'm ' + p2(s % 60) + 's';
    } else if (data.continuous) {
      label = 'VISIBILIDAD'; value = 'SIEMPRE VISIBLE';
    }
    $('l-pass').textContent = label; $('v-pass').textContent = value;
  }
  tick(); setInterval(tick, 1000);

  /* Estiliza el iframe del botón de geolocalización de la barra lateral (mismo origen). */
  const hooked = new WeakSet(), observed = new WeakSet();
  function styleLocationButton() {
    let frame;
    try { frame = window.parent.document.querySelector('[data-testid="stSidebar"] iframe[title="streamlit_geolocation.streamlit_geolocation"]'); } catch { return false; }
    if (!frame) return false;
    const apply = () => {
      try {
        const doc = frame.contentDocument; if (!doc || !doc.head) return;
        let style = doc.getElementById('satlink-location-style');
        if (!style) { style = doc.createElement('style'); style.id = 'satlink-location-style'; doc.head.appendChild(style); }
        style.textContent = data.locationCss;
        const label = () => {
          const b = doc.querySelector('button'); if (!b) return;
          b.setAttribute('aria-label', data.gpsAria); b.title = data.gpsAria;
          b.setAttribute('data-gps-using', String(data.gpsUsing));
        };
        label();
        if (!observed.has(doc)) { new MutationObserver(label).observe(doc.body, { childList: true, subtree: true }); observed.add(doc); }
      } catch { /* iframe aún no accesible */ }
    };
    if (!hooked.has(frame)) { frame.addEventListener('load', apply); hooked.add(frame); }
    apply();
    return true;
  }
  try {
    const sb = window.parent.document.querySelector('[data-testid="stSidebar"]');
    if (sb) new MutationObserver(styleLocationButton).observe(sb, { childList: true, subtree: true });
  } catch { /* sin acceso al documento padre */ }
  styleLocationButton(); setTimeout(styleLocationButton, 300); setTimeout(styleLocationButton, 1000);
})();

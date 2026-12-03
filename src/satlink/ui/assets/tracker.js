/* Mapa 2D: ground track + posición en vivo. Datos en la constante `data`. */
(() => {
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('cv');
  const ctx = canvas.getContext('2d', { alpha: false });
  const W0 = 1080, H0 = 540;
  const BG = '#040c14';
  const base = document.createElement('canvas');
  const baseCtx = base.getContext('2d', { alpha: false });
  let land = null, grat = null;
  let w = 1, h = 1, dpr = 1, ms = 1, mox = 0, moy = 0;
  let zoom = 1, ox = 0, oy = 0;
  const pointers = new Map();
  let pinch = 0;

  const project = (lon, lat) => [mox + ((lon + 180) / 360) * W0 * ms, moy + ((90 - lat) / 180) * H0 * ms];

  function buildPaths() {
    grat = new Path2D();
    for (let lon = -180; lon <= 180; lon += 30) { const x = project(lon, 0)[0]; grat.moveTo(x, moy); grat.lineTo(x, moy + H0 * ms); }
    for (let lat = -90; lat <= 90; lat += 30) { const y = project(0, lat)[1]; grat.moveTo(mox, y); grat.lineTo(mox + W0 * ms, y); }
    land = new Path2D();
    for (const ring of data.outline) {
      for (let i = 0; i < ring.length; i += 2) {
        const p = project(ring[i], ring[i + 1]);
        if (i === 0) land.moveTo(p[0], p[1]); else land.lineTo(p[0], p[1]);
      }
      land.closePath();
    }
  }

  function paintMap(c, z) {
    c.fillStyle = BG; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(91,158,203,0.11)'; c.lineWidth = 1 / z; c.stroke(grat);
    c.fillStyle = '#0d2031'; c.fill(land, 'evenodd');
    c.strokeStyle = 'rgba(102,196,255,0.42)'; c.lineWidth = 0.65 / z; c.stroke(land);
  }

  function drawBase() {
    base.width = Math.round(w * dpr); base.height = Math.round(h * dpr);
    baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintMap(baseCtx, 1);
  }

  function satPosition(now) {
    const t = data.track;
    if (!t.length) return null;
    if (now <= t[0][0]) return [t[0][1], t[0][2]];
    if (now >= t[t.length - 1][0]) return [t[t.length - 1][1], t[t.length - 1][2]];
    let lo = 0, hi = t.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m][0] <= now) lo = m; else hi = m; }
    const a = t[lo], b = t[hi], f = (now - a[0]) / (b[0] - a[0]);
    let dl = b[2] - a[2]; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
    let lon = a[2] + dl * f; if (lon > 180) lon -= 360; if (lon < -180) lon += 360;
    return [a[1] + (b[1] - a[1]) * f, lon];
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (zoom <= 1.001 && ox === 0 && oy === 0) {
      ctx.drawImage(base, 0, 0, w, h);
    } else {
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * ox, dpr * oy);
      paintMap(ctx, zoom);
    }
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * ox, dpr * oy);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#6ad8ff'; ctx.lineWidth = 2.5 / zoom;
    ctx.beginPath();
    let drawing = false, prev = null;
    for (const p of data.track) {
      if (prev !== null && Math.abs(p[2] - prev) > 180) drawing = false;
      const q = project(p[2], p[1]);
      if (drawing) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); drawing = true; }
      prev = p[2];
    }
    ctx.stroke();

    const st = project(data.station[1], data.station[0]);
    ctx.fillStyle = '#ffcc66'; ctx.beginPath(); ctx.arc(st[0], st[1], 5 / zoom, 0, 6.2832); ctx.fill();

    const pos = satPosition(Date.now());
    if (pos) {
      const s = project(pos[1], pos[0]), r = 1 / zoom;
      ctx.fillStyle = 'rgba(255,51,102,0.25)'; ctx.beginPath(); ctx.arc(s[0], s[1], 10 * r, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#ff6688'; ctx.beginPath();
      ctx.moveTo(s[0], s[1] - 6 * r); ctx.lineTo(s[0] + 6 * r, s[1]); ctx.lineTo(s[0], s[1] + 6 * r); ctx.lineTo(s[0] - 6 * r, s[1]);
      ctx.closePath(); ctx.fill();
    }
    drawLegend();
  }

  function drawLegend() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const small = w < 520, fs = small ? 10 : 12, row = small ? 17 : 22, pad = small ? 8 : 12;
    const name = data.name.length > 26 ? data.name.slice(0, 25) + '…' : data.name;
    const rows = [['#6ad8ff', 'GROUND TRACK'], ['#ff6688', 'SAT · ' + name], ['#ffcc66', 'GROUND STATION']];
    ctx.font = fs + 'px "DM Mono", monospace';
    const bw = Math.max(...rows.map(r => ctx.measureText(r[1]).width)) + pad * 2 + 14;
    ctx.fillStyle = 'rgba(4,14,26,0.86)'; ctx.fillRect(8, 8, bw, row * 3 + pad);
    ctx.strokeStyle = 'rgba(103,212,255,0.32)'; ctx.strokeRect(8.5, 8.5, bw, row * 3 + pad);
    rows.forEach((r, i) => {
      const y = 8 + pad / 2 + row * i + row / 2;
      ctx.fillStyle = r[0]; ctx.beginPath(); ctx.arc(8 + pad, y, 3, 0, 6.2832); ctx.fill();
      ctx.fillStyle = '#edf8ff'; ctx.textBaseline = 'middle'; ctx.fillText(r[1], 8 + pad + 10, y);
    });
  }

  function clampView() {
    const mw = W0 * ms, mh = H0 * ms;
    ox = mw * zoom <= w ? (w - mw * zoom) / 2 - mox * zoom : Math.max(w - (mox + mw) * zoom, Math.min(-mox * zoom, ox));
    oy = mh * zoom <= h ? (h - mh * zoom) / 2 - moy * zoom : Math.max(h - (moy + mh) * zoom, Math.min(-moy * zoom, oy));
  }
  const setTouchMode = () => { canvas.style.touchAction = zoom > 1.001 ? 'none' : 'pan-y'; canvas.style.cursor = zoom > 1.001 ? 'grab' : 'zoom-in'; };

  function zoomAt(x, y, next) {
    next = Math.max(1, Math.min(10, next));
    if (next === 1) { zoom = 1; ox = 0; oy = 0; }
    else { ox = x - (x - ox) * (next / zoom); oy = y - (y - oy) * (next / zoom); zoom = next; clampView(); }
    setTouchMode(); draw();
  }

  function resize() {
    const b = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, b.width); h = Math.max(1, b.height);
    ms = Math.min(w / W0, h / H0); mox = (w - W0 * ms) / 2; moy = (h - H0 * ms) / 2;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    buildPaths(); clampView(); drawBase(); draw();
  }

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const b = canvas.getBoundingClientRect();
    zoomAt(e.clientX - b.left, e.clientY - b.top, zoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18));
  }, { passive: false });
  canvas.addEventListener('dblclick', () => zoomAt(0, 0, 1));
  canvas.addEventListener('pointerdown', e => { pointers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); pinch = 0; });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) { const r = canvas.getBoundingClientRect(); zoomAt((a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top, zoom * d / pinch); }
      pinch = d;
    } else if (zoom > 1.001) {
      ox += e.clientX - prev[0]; oy += e.clientY - prev[1]; clampView(); draw();
    }
  });
  const up = e => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  document.getElementById('zin').onclick = () => zoomAt(w / 2, h / 2, zoom * 1.6);
  document.getElementById('zout').onclick = () => zoomAt(w / 2, h / 2, zoom / 1.6);

  new ResizeObserver(resize).observe(stage);
  resize(); setTouchMode();
  setInterval(() => { if (!document.hidden) draw(); }, 1000);
})();

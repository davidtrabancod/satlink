/* Globo 3D en canvas 2D: tierra de puntos, órbita y satélite en vivo. */
(() => {
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('cv');
  const ctx = canvas.getContext('2d', { alpha: false });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const D = Math.PI / 180;
  const R = data.earthRadius;

  // --- datos -----------------------------------------------------------
  const b64 = (s, T) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };
  const lats = b64(data.landLat, Int8Array), lons = b64(data.landLon, Int16Array);
  const N = lats.length;
  const land = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const la = lats[i] * D, lo = lons[i] * D;
    land[i * 3] = Math.cos(la) * Math.cos(lo); land[i * 3 + 1] = Math.cos(la) * Math.sin(lo); land[i * 3 + 2] = Math.sin(la);
  }
  const cart = (lat, lon, alt) => { const r = (R + alt) / R, la = lat * D, lo = lon * D; return [r * Math.cos(la) * Math.cos(lo), r * Math.cos(la) * Math.sin(lo), r * Math.sin(la)]; };
  const track = data.track.map(p => ({ t: p[0], v: cart(p[1], p[2], p[3]) }));
  const orbit = track.map(p => p.v);
  const station = cart(data.station[0], data.station[1], 0);

  function satNow() {
    const now = Date.now();
    if (now <= track[0].t) return track[0].v;
    if (now >= track[track.length - 1].t) return track[track.length - 1].v;
    let lo = 0, hi = track.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track[m].t <= now) lo = m; else hi = m; }
    const f = (now - track[lo].t) / (track[hi].t - track[lo].t), a = track[lo].v, b = track[hi].v;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }

  const stars = Array.from({ length: 120 }, (_, i) => {
    const a = Math.sin((i + 1) * 127.1) * 43758.5453, b = Math.sin((i + 1) * 269.5) * 22578.1459;
    return { x: (a - Math.floor(a)) * 0.96 + 0.02, y: (b - Math.floor(b)) * 0.96 + 0.02, s: 0.5 + (i % 4) * 0.35, a: 0.12 + (i % 5) * 0.045 };
  });
  const gratLines = [];
  for (let la = -60; la <= 60; la += 30) { const pts = []; for (let lo = -180; lo <= 180; lo += 4) pts.push(cart(la, lo, 0)); gratLines.push(pts); }
  for (let lo = -180; lo < 180; lo += 30) { const pts = []; for (let la = -88; la <= 88; la += 4) pts.push(cart(la, lo, 0)); gratLines.push(pts); }

  // --- estado ----------------------------------------------------------
  let w = 0, h = 0, cx = 0, cy = 0, radius = 0, dpr = 1;
  let camLon = -0.35, camTilt = -1.15;
  let dragging = false, lastX = 0, lastY = 0, last = 0, visible = true, running = false;
  let stride = 1, avg = 12, frames = 0;
  const bins = [new Float32Array(N * 3), new Float32Array(N * 3), new Float32Array(N * 3)];
  const counts = [0, 0, 0];
  let bg = null;

  function resize() {
    const b = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    w = Math.max(1, b.width); h = Math.max(1, b.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = w / 2; cy = h * 0.5; radius = Math.min(w * 0.4, h * 0.44);
    bg = document.createElement('canvas'); bg.width = canvas.width; bg.height = canvas.height;
    const g = bg.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#020b19'; g.fillRect(0, 0, w, h);
    const v = g.createRadialGradient(cx, cy, radius * 0.2, cx, cy, Math.max(w, h) * 0.8);
    v.addColorStop(0, 'rgba(7,37,73,0.18)'); v.addColorStop(1, 'rgba(0,3,12,0.2)');
    g.fillStyle = v; g.fillRect(0, 0, w, h);
    for (const s of stars) { g.fillStyle = 'rgba(126,196,255,' + s.a + ')'; g.fillRect(s.x * w, s.y * h, s.s, s.s); }
    const halo = g.createRadialGradient(cx, cy, radius * 0.82, cx, cy, radius * 1.32);
    halo.addColorStop(0, 'rgba(0,163,255,0.34)'); halo.addColorStop(0.42, 'rgba(0,111,255,0.2)'); halo.addColorStop(1, 'rgba(0,54,200,0)');
    g.fillStyle = halo; g.beginPath(); g.arc(cx, cy, radius * 1.32, 0, 6.2832); g.fill();
    const ocean = g.createRadialGradient(cx - radius * 0.34, cy - radius * 0.38, radius * 0.04, cx + radius * 0.12, cy + radius * 0.16, radius * 1.16);
    ocean.addColorStop(0, '#123b66'); ocean.addColorStop(0.38, '#08274b'); ocean.addColorStop(0.78, '#04152f'); ocean.addColorStop(1, '#010817');
    g.fillStyle = ocean; g.beginPath(); g.arc(cx, cy, radius, 0, 6.2832); g.fill();
    draw();
  }

  const rot = (p, cl, sl, ct, st) => { const x = p[0] * cl - p[1] * sl, y = p[0] * sl + p[1] * cl; return [x, y * ct - p[2] * st, y * st + p[2] * ct]; };
  const scr = q => [cx + q[0] * radius, cy - q[1] * radius];
  const occluded = q => q[2] < 0 && Math.hypot(q[0], q[1]) < 1;

  function drawGraticule(cl, sl, ct, st) {
    ctx.beginPath();
    for (const line of gratLines) {
      let on = false;
      for (let i = 0; i < line.length; i += stride) {
        const q = rot(line[i], cl, sl, ct, st);
        if (q[2] <= 0) { on = false; continue; }
        const s = scr(q); if (on) ctx.lineTo(s[0], s[1]); else { ctx.moveTo(s[0], s[1]); on = true; }
      }
    }
    ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(74,190,255,0.22)'; ctx.stroke();
  }

  function drawLand(cl, sl, ct, st) {
    counts[0] = counts[1] = counts[2] = 0;
    for (let i = 0; i < N; i += stride) {
      const x = land[i * 3], y = land[i * 3 + 1], z = land[i * 3 + 2];
      const ry = x * sl + y * cl, depth = ry * st + z * ct;
      if (depth <= 0) continue;
      const bin = depth > 0.66 ? 2 : depth > 0.33 ? 1 : 0, a = bins[bin], k = counts[bin];
      a[k] = cx + (x * cl - y * sl) * radius; a[k + 1] = cy - (ry * ct - z * st) * radius; a[k + 2] = 0.9 + depth * 0.9;
      counts[bin] += 3;
    }
    const sz = Math.max(1, radius / 230) * (1 + (stride - 1) * 0.35);
    const colors = ['rgba(23,122,255,0.7)', 'rgba(38,166,255,0.88)', 'rgba(126,232,255,1)'];
    ctx.globalCompositeOperation = 'screen';
    for (let b = 0; b < 3; b++) {
      ctx.beginPath();
      const a = bins[b];
      for (let i = 0; i < counts[b]; i += 3) { const s = a[i + 2] * sz; ctx.rect(a[i] - s, a[i + 1] - s, s * 2, s * 2); }
      ctx.fillStyle = colors[b]; ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawOrbit(cl, sl, ct, st) {
    // Se divide la órbita en tramos visibles (delante / detrás de la Tierra) y se oculta la parte tapada.
    const paths = { rear: [], front: [] };
    let cur = null, side = null;
    const sub = dragging ? 2 : 4;
    for (let i = 0; i < orbit.length - 1; i++) {
      for (let k = (i === 0 ? 0 : 1); k <= sub; k++) {
        const f = k / sub, a = orbit[i], b = orbit[i + 1];
        const q = rot([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f], cl, sl, ct, st);
        if (occluded(q)) { cur = null; side = null; continue; }
        const sd = q[2] < 0 ? 'rear' : 'front';
        if (!cur || sd !== side) { cur = []; paths[sd].push(cur); side = sd; }
        cur.push(scr(q));
      }
    }
    ctx.globalCompositeOperation = 'screen';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2;
    for (const sd of ['rear', 'front']) {
      ctx.strokeStyle = sd === 'rear' ? 'rgba(30,176,255,0.55)' : 'rgba(30,176,255,0.95)';
      ctx.beginPath();
      for (const p of paths[sd]) { if (p.length < 2) continue; ctx.moveTo(p[0][0], p[0][1]); for (let j = 1; j < p.length; j++) ctx.lineTo(p[j][0], p[j][1]); }
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function marker(v, cl, sl, ct, st, fill, glow, r) {
    const q = rot(v, cl, sl, ct, st);
    if (occluded(q)) return;
    const s = scr(q);
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(s[0], s[1], r * 2, 0, 6.2832); ctx.fill();
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.2832); ctx.fill();
  }

  function draw() {
    const cl = Math.cos(camLon), sl = Math.sin(camLon), ct = Math.cos(camTilt), st = Math.sin(camTilt);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(bg, 0, 0, w, h);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius * 0.999, 0, 6.2832); ctx.clip();
    drawGraticule(cl, sl, ct, st); drawLand(cl, sl, ct, st);
    ctx.restore();
    drawOrbit(cl, sl, ct, st);
    marker(station, cl, sl, ct, st, '#ffcc66', 'rgba(255,198,92,0.3)', 3);
    marker(satNow(), cl, sl, ct, st, '#e8fbff', 'rgba(35,174,255,0.4)', 3.6);
    const atm = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, radius * 0.68, cx, cy, radius * 1.03);
    atm.addColorStop(0, 'rgba(84,194,255,0)'); atm.addColorStop(0.84, 'rgba(26,151,255,0.08)');
    atm.addColorStop(0.97, 'rgba(87,220,255,0.6)'); atm.addColorStop(1, 'rgba(22,124,255,0.16)');
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(cx, cy, radius, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(137,235,255,0.9)'; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // --- bucle -----------------------------------------------------------
  const interval = coarse ? 42 : 30;
  function frame(ts) {
    running = false;
    if (!visible || document.hidden) return;
    if (!last || ts - last >= interval || dragging) {
      const t0 = performance.now();
      if (last && !dragging && !reduced) camLon += 0.000045 * Math.min(ts - last, 100);
      last = ts; draw();
      // calidad adaptativa: si el fotograma tarda mucho, se dibujan menos puntos
      avg = avg * 0.9 + (performance.now() - t0) * 0.1;
      if (++frames % 20 === 0) { if (avg > 20 && stride < 4) stride++; else if (avg < 7 && stride > 1) stride--; }
    }
    schedule();
  }
  function schedule() { if (running || reduced && !dragging || !visible) return; running = true; requestAnimationFrame(frame); }
  const kick = () => { last = 0; if (reduced) draw(); else schedule(); };

  canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; kick(); });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    camLon += (e.clientX - lastX) * 0.008;
    // en táctil el scroll vertical es de la página; la inclinación solo se cambia con ratón
    if (e.pointerType === 'mouse') camTilt = Math.max(-1.35, Math.min(1.35, camTilt + (e.clientY - lastY) * 0.006));
    lastX = e.clientX; lastY = e.clientY;
    if (reduced) draw();
  });
  const end = () => { dragging = false; canvas.style.cursor = 'grab'; kick(); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) kick(); }).observe(stage);
  document.addEventListener('visibilitychange', kick);
  new ResizeObserver(resize).observe(stage);
  resize(); kick();
})();

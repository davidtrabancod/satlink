/* SatLink "Mi cielo": starfield, live globe, camera fly-to, night view with city lights, hero copy. */
(function () {
  "use strict";
  var TAU = Math.PI * 2, PI = Math.PI;
  var RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (id) { return document.getElementById(id); };
  var sky = $("sky"), gc = $("globe");
  if (!sky || !gc) return;
  var sc = sky.getContext("2d"), g = gc.getContext("2d"), gwrap = $("globeWrap");

  /* ---------- effects ---------- */
  var PRESETS = {
    max: { cam: 1, cities: 1, stars: 1, shoot: 1, nebula: 1, grain: 1, glow: 1, rotate: 1, orbit: 1, shimmer: 1, parallax: 1 },
    bal: { cam: 1, cities: 1, stars: 1, shoot: 1, nebula: 1, grain: 0, glow: 0, rotate: 1, orbit: 1, shimmer: 1, parallax: 1 },
    min: { cam: 0, cities: 1, stars: 0, shoot: 0, nebula: 0, grain: 0, glow: 0, rotate: 1, orbit: 1, shimmer: 0, parallax: 0 }
  };
  var fx = Object.assign({}, PRESETS.bal);
  try { var saved = JSON.parse(localStorage.getItem("satlinkFx") || "null"); if (saved) Object.assign(fx, saved); } catch (_) {}
  if (RM) { fx.cam = 0; fx.shoot = 0; fx.rotate = 0; fx.shimmer = 0; fx.glow = 0; }
  var boxes = document.querySelectorAll("[data-fx]");
  function applyFx() {
    boxes.forEach(function (b) { b.checked = !!fx[b.dataset.fx]; document.body.classList.toggle("no-" + b.dataset.fx, !fx[b.dataset.fx]); });
    if (!fx.stars) sc.clearRect(0, 0, W, H);
    starsDirty = true; if (typeof wake === "function") wake();
    try { localStorage.setItem("satlinkFx", JSON.stringify(fx)); } catch (_) {}
  }
  boxes.forEach(function (b) { b.addEventListener("change", function () { fx[b.dataset.fx] = b.checked ? 1 : 0; applyFx(); }); });
  document.querySelectorAll("[data-p]").forEach(function (b) { b.addEventListener("click", function () { Object.assign(fx, PRESETS[b.dataset.p]); applyFx(); }); });
  var fxBtn = $("fxBtn"), fxPanel = $("fxPanel");
  fxBtn.addEventListener("click", function () { var o = fxPanel.hidden; fxPanel.hidden = !o; fxBtn.setAttribute("aria-expanded", o); });
  document.addEventListener("pointerdown", function (e) { if (!fxPanel.hidden && !fxPanel.contains(e.target) && !fxBtn.contains(e.target)) { fxPanel.hidden = true; fxBtn.setAttribute("aria-expanded", "false"); } });

  /* ---------- starfield ---------- */
  var W = 0, H = 0, DPR = 1, stars = [], shoots = [], nextShoot = 2.5, dtGlobal = .016;
  var mouse = { nx: 0, ny: 0, x: innerWidth / 2, y: innerHeight / 2 }, parX = 0, parY = 0;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }
  var COLS = ["255,255,255", "255,255,255", "200,215,255", "200,215,255", "255,235,210", "215,255,138"];
  function makeStars() {
    stars = [];
    var n = Math.round(W * H / 1900);
    for (var i = 0; i < n; i++) {
      var layer = i % 10 < 6 ? 0 : (i % 10 < 9 ? 1 : 2), x = Math.random() * W, y = Math.random() * H;
      if (layer === 0 && Math.random() < .4) y = H * (.88 - .78 * x / W) + gauss() * H * .08;
      stars.push({ x: x, y: y, r: [.6, .95, 1.45][layer] * rnd(.75, 1.2), a: rnd(.4, 1) * (layer ? 1 : .85), d: [.012, .03, .06][layer], ph: rnd(0, TAU), sp: rnd(.4, 2.2), c: COLS[(Math.random() * COLS.length) | 0], glint: layer === 2 && Math.random() < .3 });
    }
  }
  function resize() {
    DPR = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
    sky.width = W * DPR; sky.height = H * DPR; sc.setTransform(DPR, 0, 0, DPR, 0, 0); makeStars();
    var s = gc.clientWidth || 600; gc.width = s * DPR; gc.height = s * DPR;
  }
  var camOff = 0, camV = 0, nightK = 0;
  function drawSky(t) {
    sc.clearRect(0, 0, W, H);
    var mx = fx.parallax ? parX : 0, my = fx.parallax ? parY : 0, i, s, x, y, a, boost = 1 + .3 * nightK;
    var streak = Math.abs(camV) > .9, dir = camV < 0 ? 1 : -1, sf = Math.min(5, Math.abs(camV) - .9);
    for (i = 0; i < stars.length; i++) {
      s = stars[i]; x = s.x + camOff * s.d * 1800 - mx * s.d * 500; y = s.y - my * s.d * 500;
      x = ((x % W) + W) % W;
      a = Math.min(1, s.a * (RM ? 1 : (.62 + .38 * Math.sin(t * s.sp + s.ph))) * boost);
      if (streak) {
        var len = sf * (8 + s.d * 900); sc.strokeStyle = "rgba(" + s.c + "," + a.toFixed(3) + ")"; sc.lineWidth = s.r * 1.2;
        sc.beginPath(); sc.moveTo(x - dir * len, y); sc.lineTo(x, y); sc.stroke(); continue;
      }
      sc.fillStyle = "rgba(" + s.c + "," + a.toFixed(3) + ")";
      if (s.r < 1) sc.fillRect(x - s.r, y - s.r, s.r * 2, s.r * 2); else { sc.beginPath(); sc.arc(x, y, s.r, 0, TAU); sc.fill(); }
      if (s.glint) { sc.fillRect(x - s.r * 7, y - .4, s.r * 14, .8); sc.fillRect(x - .4, y - s.r * 7, .8, s.r * 14); }
    }
    if (!document.body.classList.contains("tab-sky")) shoots.length = 0;
    else if (fx.shoot) {
      if (t > nextShoot) { shoots.push({ x: rnd(W * .35, W * 1.05), y: rnd(-20, H * .35), vx: -rnd(750, 1100), vy: rnd(380, 520), life: 0 }); nextShoot = t + rnd(3.5, 8); }
      for (i = shoots.length - 1; i >= 0; i--) {
        var o = shoots[i]; o.life += dtGlobal; o.x += o.vx * dtGlobal; o.y += o.vy * dtGlobal;
        var k = 1 - o.life / 1.1; if (k <= 0) { shoots.splice(i, 1); continue; }
        var len2 = Math.hypot(o.vx, o.vy), ux = o.vx / len2, uy = o.vy / len2, tx = o.x - ux * 170, ty = o.y - uy * 170;
        var gr = sc.createLinearGradient(o.x, o.y, tx, ty); gr.addColorStop(0, "rgba(255,255,255," + k + ")"); gr.addColorStop(1, "rgba(215,255,138,0)");
        sc.strokeStyle = gr; sc.lineWidth = 1.6; sc.beginPath(); sc.moveTo(o.x, o.y); sc.lineTo(tx, ty); sc.stroke();
      }
    }
  }

  /* ---------- state ---------- */
  var dots = [], lights = [], lightsRequested = false;
  var L0 = -.38, P0 = .42, zoom = 1, vel = 0, dragging = false, lastX = 0, lastY = 0;
  var follow = true, night = false, nightT = 0, tt = 0;
  var station = { lat: 43.5357, lon: -5.6615 };
  var cur = null; /* { name, group, short, alt, track:[{t,l,p,r}], mission } */
  var sp = { lon: 0, lat: 0, r: 1.06, ok: false };
  var cam = { on: false, t0: 0, dur: 2, L0a: 0, L0b: 0, P0a: 0, P0b: 0, za: 1, zb: 1, dip: .22 };
  var LABELS = [["TOKIO", 139.7, 35.7], ["DELHI", 77.2, 28.6], ["SHANGÁI", 121.5, 31.2], ["EL CAIRO", 31.2, 30], ["MOSCÚ", 37.6, 55.8], ["LONDRES", -.1, 51.5], ["NUEVA YORK", -74, 40.7], ["SÃO PAULO", -46.6, -23.5], ["CIUDAD DE MÉXICO", -99.1, 19.4], ["LAGOS", 3.4, 6.5], ["ESTAMBUL", 29, 41], ["BOMBAY", 72.9, 19.1], ["PEKÍN", 116.4, 39.9], ["MADRID", -3.7, 40.4]];

  function angDiff(b, a) { var d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
  function ease(k) { return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; }
  function clampP(p) { return Math.max(-.9, Math.min(.9, p)); }
  function sunLon() { var n = new Date(), uh = n.getUTCHours() + n.getUTCMinutes() / 60 + n.getUTCSeconds() / 3600; return -(uh - 12) * 15 * PI / 180; }
  function sunDec() { var n = new Date(), d = (n - Date.UTC(n.getUTCFullYear(), 0, 0)) / 864e5; return -23.44 * Math.cos(TAU / 365 * (d + 10)) * PI / 180; }
  function flyTo(Lb, Pb, zb, dur, dip) {
    if (!fx.cam) { L0 = Lb; P0 = Pb; zoom = zb; cam.on = false; return; }
    cam.on = true; cam.t0 = tt; cam.dur = dur || 2; cam.L0a = L0; cam.L0b = L0 + angDiff(Lb, L0); cam.P0a = P0; cam.P0b = Pb; cam.za = zoom; cam.zb = zb; cam.dip = dip == null ? .22 : dip;
  }
  function satZoom() { return cur && cur.alt > 20000 ? .56 : 1; }
  function followTarget() { return [sp.lon * PI / 180, clampP(sp.lat * .7 + .15)]; }

  /* position of the satellite along its real track (interpolated by timestamp) */
  function trackAt(ms) {
    var tr = cur && cur.track; if (!tr || tr.length < 2) return null;
    if (ms <= tr[0].t) return tr[0];
    if (ms >= tr[tr.length - 1].t) return tr[tr.length - 1];
    var lo = 0, hi = tr.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (tr[mid].t <= ms) lo = mid; else hi = mid; }
    var a = tr[lo], b = tr[hi], f = (ms - a.t) / (b.t - a.t);
    return { l: a.l + angDiff(b.l, a.l) * f, p: a.p + (b.p - a.p) * f, r: a.r + (b.r - a.r) * f };
  }
  function updateSub() {
    var p = trackAt(Date.now() + serverSkew);
    if (!p) return;
    sp.lon = p.l * 180 / PI; sp.lat = p.p; sp.r = p.r; sp.l = p.l; sp.ok = true;
  }
  var serverSkew = 0;

  function updateCam(dt) {
    updateSub();
    if (cam.on) {
      var k = Math.min(1, (tt - cam.t0) / cam.dur), e = ease(k);
      L0 = cam.L0a + (cam.L0b - cam.L0a) * e; P0 = cam.P0a + (cam.P0b - cam.P0a) * e;
      zoom = cam.za + (cam.zb - cam.za) * e - cam.dip * Math.sin(PI * k);
      if (k >= 1) { cam.on = false; zoom = cam.zb; }
    } else if (!dragging) {
      if (follow && !night && sp.ok) { var f = 1 - Math.exp(-dt * 3), tg = followTarget(); L0 += angDiff(tg[0], L0) * f; P0 += (tg[1] - P0) * f; }
      else if (fx.rotate && !night) L0 -= .085 * dt;
      if (Math.abs(vel) > .001) { L0 += vel * dt; vel *= Math.pow(.04, dt); }
    }
    nightK += (nightT - nightK) * (1 - Math.exp(-dt * 2));
  }

  /* ---------- data ---------- */
  function load(url) { return fetch(url).then(function (r) { return r.json(); }); }
  function prep(d, withK) { return d.map(function (p) { var l = p[0] * PI / 180, q = p[1] * PI / 180; var o = { l: l, cl: Math.cos(l), sl: Math.sin(l), cp: Math.cos(q), sp: Math.sin(q) }; if (withK) o.k = p[2]; return o; }); }
  load("/assets/dots.json").then(function (d) { dots = prep(d); }).catch(function () {});
  function ensureLights() { if (lightsRequested) return; lightsRequested = true; load("/assets/lights.json").then(function (d) { lights = prep(d, true); }).catch(function () { lightsRequested = false; }); }
  if ("requestIdleCallback" in window) requestIdleCallback(ensureLights, { timeout: 4000 }); else setTimeout(ensureLights, 2500);

  gc.addEventListener("pointerdown", function (e) { dragging = true; cam.on = false; lastX = e.clientX; lastY = e.clientY; vel = 0; gc.setPointerCapture(e.pointerId); });
  gc.addEventListener("pointermove", function (e) {
    if (!dragging) return; var dx = e.clientX - lastX, dy = e.clientY - lastY; lastX = e.clientX; lastY = e.clientY;
    if (follow) { follow = false; syncUi(); }
    L0 -= dx * .006; P0 = clampP(P0 + dy * .004); vel = -dx * .006 * 60;
  });
  gc.addEventListener("pointerup", function () { dragging = false; });
  gc.addEventListener("pointercancel", function () { dragging = false; });

  /* ---------- globe ---------- */
  var buckets = [], lb = [], bk; for (bk = 0; bk < 8; bk++) buckets.push({ x: [], y: [] }); for (bk = 0; bk < 6; bk++) lb.push({ x: [], y: [] });
  function prj(l, p, cP, sP) { var cp = Math.cos(p), sp2 = Math.sin(p), dl = l - L0, cd = Math.cos(dl); return [cp * Math.sin(dl), cP * sp2 - sP * cp * cd, sP * sp2 + cP * cp * cd]; }
  function prjR(l, p, r, cP, sP) { var q = prj(l, p, cP, sP); return [q[0] * r, q[1] * r, q[2] * r]; }
  function vis(p) { return p[2] > 0 || p[0] * p[0] + p[1] * p[1] > 1; }
  function drawGlobe(t) {
    var S = gc.width / DPR, R = S * .4 * zoom, cx = S / 2, cy = S / 2, i, d, j, p, nk = nightK;
    g.setTransform(DPR, 0, 0, DPR, 0, 0); g.clearRect(0, 0, S, S);
    var cP = Math.cos(P0), sP = Math.sin(P0), cL = Math.cos(L0), sL = Math.sin(L0);
    var sl = sunLon(), sdec = sunDec(), scd = Math.cos(sdec), sdl = sl - L0;
    var sun = [scd * Math.sin(sdl), cP * Math.sin(sdec) - sP * scd * Math.cos(sdl), sP * Math.sin(sdec) + cP * scd * Math.cos(sdl)];
    var ar = (215 - 95 * nk) | 0, ag2 = (255 - 85 * nk) | 0, ab = (138 + 117 * nk) | 0;
    var ag = g.createRadialGradient(cx, cy, R * .97, cx, cy, R * 1.24);
    ag.addColorStop(0, "rgba(" + ar + "," + ag2 + "," + ab + "," + (.22 + .04 * nk) + ")"); ag.addColorStop(.3, "rgba(140,200,255,.08)"); ag.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = ag; g.beginPath(); g.arc(cx, cy, R * 1.24, 0, TAU); g.fill();
    var dg = g.createRadialGradient(cx + sun[0] * R * .45, cy - sun[1] * R * .45, R * .05, cx, cy, R * 1.02);
    dg.addColorStop(0, "#1c201b"); dg.addColorStop(1, "#07080a");
    g.fillStyle = dg; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    /* graticule */
    g.strokeStyle = "rgba(244,242,236,.07)"; g.lineWidth = 1; g.beginPath();
    var la, lo, pr, on;
    for (la = -60; la <= 60; la += 30) { on = false; for (lo = -180; lo <= 180; lo += 6) { pr = prj(lo * PI / 180, la * PI / 180, cP, sP); if (pr[2] > 0) { if (on) g.lineTo(cx + pr[0] * R, cy - pr[1] * R); else g.moveTo(cx + pr[0] * R, cy - pr[1] * R); on = true; } else on = false; } }
    for (lo = -180; lo < 180; lo += 30) { on = false; for (la = -90; la <= 90; la += 6) { pr = prj(lo * PI / 180, la * PI / 180, cP, sP); if (pr[2] > 0) { if (on) g.lineTo(cx + pr[0] * R, cy - pr[1] * R); else g.moveTo(cx + pr[0] * R, cy - pr[1] * R); on = true; } else on = false; } }
    g.stroke();
    /* land dots, shaded by the real day/night terminator */
    for (bk = 0; bk < 8; bk++) { buckets[bk].x.length = 0; buckets[bk].y.length = 0; }
    for (i = 0; i < dots.length; i++) {
      d = dots[i]; var cd = d.cl * cL + d.sl * sL, z = sP * d.sp + cP * d.cp * cd; if (z <= .02) continue;
      var x = d.cp * (d.sl * cL - d.cl * sL), y = cP * d.sp - sP * d.cp * cd, lit = x * sun[0] + y * sun[1] + z * sun[2];
      var kk = lit < -.12 ? 0 : (lit > .25 ? 1 : (lit + .12) / .37), a = (.2 + .8 * kk) * Math.min(1, z * 2.4) * (1 - .3 * nk), b = Math.min(7, (a * 8) | 0);
      buckets[b].x.push(cx + x * R); buckets[b].y.push(cy - y * R);
    }
    var r = S * .0031 * (.55 + .45 * zoom);
    for (bk = 0; bk < 8; bk++) {
      var f = bk / 7, al = ((bk + .6) / 8).toFixed(2);
      g.fillStyle = "rgba(" + ((110 + 134 * f) | 0) + "," + ((140 + 102 * f) | 0) + "," + ((210 + 26 * f) | 0) + "," + al + ")";
      g.beginPath(); var bx = buckets[bk].x, by = buckets[bk].y;
      for (i = 0; i < bx.length; i++) { g.moveTo(bx[i] + r, by[i]); g.arc(bx[i], by[i], r, 0, TAU); }
      g.fill();
    }
    /* city lights */
    if (fx.cities && lights.length && nk > .02) {
      for (bk = 0; bk < 6; bk++) { lb[bk].x.length = 0; lb[bk].y.length = 0; }
      var bigx = [], bigy = [], inten = .5 + .5 * nk;
      for (i = 0; i < lights.length; i++) {
        d = lights[i]; var cd2 = d.cl * cL + d.sl * sL, z2 = sP * d.sp + cP * d.cp * cd2; if (z2 <= .04) continue;
        var x2 = d.cp * (d.sl * cL - d.cl * sL), y2 = cP * d.sp - sP * d.cp * cd2, lit2 = x2 * sun[0] + y2 * sun[1] + z2 * sun[2];
        var nf = lit2 < -.12 ? 1 : (lit2 > .1 ? 0 : (.1 - lit2) / .22); if (nf < .03) continue;
        var a2 = nf * (.25 + .75 * d.k / 9) * inten * Math.min(1, z2 * 2.4), b2 = Math.min(5, (a2 * 6) | 0);
        lb[b2].x.push(cx + x2 * R); lb[b2].y.push(cy - y2 * R);
        if (d.k >= 8) { bigx.push(cx + x2 * R); bigy.push(cy - y2 * R); }
      }
      g.globalCompositeOperation = "lighter";
      var rr = S * (.0011 + .0007 * nk) * (.6 + .4 * zoom);
      g.fillStyle = "rgba(255,150,60," + (.016 + .022 * nk).toFixed(3) + ")"; g.beginPath();
      for (i = 0; i < bigx.length; i++) { g.moveTo(bigx[i] + rr * 6, bigy[i]); g.arc(bigx[i], bigy[i], rr * 6, 0, TAU); }
      g.fill();
      for (bk = 0; bk < 6; bk++) {
        g.fillStyle = "rgba(255," + (170 + bk * 14) + "," + (90 + bk * 22) + "," + ((bk + .8) / 6 * .7).toFixed(2) + ")";
        g.beginPath(); var lx = lb[bk].x, ly = lb[bk].y, rb = rr * (1 + bk * .1);
        if (bk < 3) { var sz = rb * 1.8; for (i = 0; i < lx.length; i++) g.rect(lx[i] - rb, ly[i] - rb, sz, sz); }
        else for (i = 0; i < lx.length; i++) { g.moveTo(lx[i] + rb, ly[i]); g.arc(lx[i], ly[i], rb, 0, TAU); }
        g.fill();
      }
      g.globalCompositeOperation = "source-over";
      if (nk > .05) {
        g.font = '500 10px "JetBrains Mono",monospace';
        for (i = 0; i < LABELS.length; i++) {
          var L = LABELS[i]; pr = prj(L[1] * PI / 180, L[2] * PI / 180, cP, sP); if (pr[2] < .3) continue;
          var lt = pr[0] * sun[0] + pr[1] * sun[1] + pr[2] * sun[2]; if (lt > 0) continue;
          var la3 = nk * Math.min(1, (pr[2] - .3) * 3) * Math.min(1, -lt * 4);
          g.fillStyle = "rgba(255,214,160," + (la3 * .9).toFixed(2) + ")"; g.fillText(L[0], cx + pr[0] * R + 8, cy - pr[1] * R + 3);
        }
      }
    }
    g.strokeStyle = "rgba(244,242,236,.2)"; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
    /* ground station */
    var st = prj(station.lon * PI / 180, station.lat * PI / 180, cP, sP);
    if (st[2] > 0) {
      var sx = cx + st[0] * R, sy = cy - st[1] * R, ph = (t * .7) % 1;
      g.strokeStyle = "rgba(215,255,138," + (1 - ph).toFixed(2) + ")"; g.lineWidth = 1.5; g.beginPath(); g.arc(sx, sy, 5 + ph * 18, 0, TAU); g.stroke();
      g.fillStyle = "#D7FF8A"; g.beginPath(); g.arc(sx, sy, 3.2, 0, TAU); g.fill();
      g.fillStyle = "rgba(244,242,236,.85)"; g.font = '500 10px "JetBrains Mono",monospace'; g.fillText("TU ESTACIÓN", sx + 12, sy + 3);
    }
    /* real orbit track + satellite */
    if (fx.orbit && cur && cur.track && cur.track.length > 1 && sp.ok) {
      var tr = cur.track, now = Date.now() + serverSkew, pa, pb, qa, qb;
      for (var pass = 0; pass < 2; pass++) {
        g.beginPath(); pa = null;
        for (j = 0; j < tr.length; j++) {
          qb = tr[j]; pb = prjR(qb.l, qb.p, qb.r, cP, sP);
          var isFuture = qb.t >= now;
          if (pa && (pass === 0 ? !isFuture : isFuture) && vis(pa) && vis(pb) && (pa[2] > 0 || pb[2] > 0)) { g.moveTo(cx + pa[0] * R, cy - pa[1] * R); g.lineTo(cx + pb[0] * R, cy - pb[1] * R); }
          pa = pb;
        }
        g.strokeStyle = pass === 0 ? "rgba(215,255,138,.28)" : "rgba(215,255,138,.85)"; g.lineWidth = pass === 0 ? 1 : 1.6; g.stroke();
      }
      /* sub-satellite point on the surface */
      var sb = prj(sp.l, sp.lat, cP, sP);
      if (sb[2] > 0) {
        var bx2 = cx + sb[0] * R, by2 = cy - sb[1] * R;
        g.strokeStyle = "rgba(215,255,138,.8)"; g.lineWidth = 1.2; g.setLineDash([3, 3]); g.beginPath(); g.arc(bx2, by2, 9, 0, TAU); g.stroke(); g.setLineDash([]);
        g.beginPath(); g.moveTo(bx2 - 14, by2); g.lineTo(bx2 - 5, by2); g.moveTo(bx2 + 5, by2); g.lineTo(bx2 + 14, by2); g.moveTo(bx2, by2 - 14); g.lineTo(bx2, by2 - 5); g.moveTo(bx2, by2 + 5); g.lineTo(bx2, by2 + 14); g.stroke();
      }
      /* comet trail */
      var trailStep = cur.alt > 20000 ? 600000 : 8000;
      for (j = 30; j >= 1; j--) {
        var tp = trackAt(now - j * trailStep); if (!tp) continue;
        var q = prjR(tp.l, tp.p, tp.r, cP, sP); if (!vis(q)) continue;
        var kf = 1 - j / 30; g.fillStyle = "rgba(215,255,138," + (kf * kf * .75).toFixed(3) + ")"; g.beginPath(); g.arc(cx + q[0] * R, cy - q[1] * R, 1 + kf * 2.6, 0, TAU); g.fill();
      }
      p = prjR(sp.l, sp.lat, sp.r, cP, sP);
      if (vis(p)) {
        var px = cx + p[0] * R, py = cy - p[1] * R, gg = g.createRadialGradient(px, py, 0, px, py, 22);
        gg.addColorStop(0, "rgba(215,255,138,.6)"); gg.addColorStop(1, "rgba(215,255,138,0)");
        g.fillStyle = gg; g.beginPath(); g.arc(px, py, 22, 0, TAU); g.fill();
        g.fillStyle = "#fff"; g.beginPath(); g.arc(px, py, 3.6, 0, TAU); g.fill();
        g.strokeStyle = "rgba(244,242,236,.5)"; g.lineWidth = 1; g.beginPath(); g.moveTo(px + 6, py - 6); g.lineTo(px + 30, py - 26); g.lineTo(px + 44, py - 26); g.stroke();
        g.fillStyle = "#F4F2EC"; g.font = '500 11px "JetBrains Mono",monospace';
        g.fillText(cur.short + " · " + Math.round(cur.alt).toLocaleString("es-ES") + " km", px + 48, py - 22);
      }
    }
    gwrap.style.transform = fx.parallax ? "translate3d(" + (-mouse.nx * 14).toFixed(1) + "px," + (-mouse.ny * 9).toFixed(1) + "px,0)" : "none";
  }

  /* ---------- hero, dock and controls ---------- */
  var heroEl = $("hero"), h1 = $("h1"), leadEl = $("lead"), liveTxt = $("liveTxt"), followBtn = $("follow"), ntag = $("ntag"), nightBtn = $("nightBtn"), track = $("track");
  function words(str, i0) { return str.split(" ").map(function (w, i) { return '<span class="w"><span style="--i:' + (i0 + i) + '">' + w.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</span></span>"; }).join(" "); }
  function shortName(n) {
    if (/^ISS \(/.test(n)) return "La ISS";
    if (/^CSS \(/.test(n)) return "Tiangong";
    if (/^STARLINK/.test(n)) return "Starlink" + n.slice(8);
    return n.replace(/\s*\(.*\)\s*$/, "");
  }
  function setHero(lines) {
    var n1 = lines[0].split(" ").length, n2 = lines[1].split(" ").length;
    h1.innerHTML = words(lines[0], 0) + "<br>" + words(lines[1], n1) + ' <span class="w"><span class="shim" style="--i:' + (n1 + n2) + '">' + lines[2] + "</span></span>";
    var longest = Math.max(lines[0].length, lines[1].length);
    h1.style.fontSize = longest > 16 ? "clamp(38px,5vw,70px)" : longest > 12 ? "clamp(46px,6.2vw,92px)" : "";
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function hhmm(iso) { var d = new Date(iso); return pad2(d.getUTCHours()) + ":" + pad2(d.getUTCMinutes()); }
  function etaText(sec) {
    if (sec < 90 * 60) return "en " + Math.max(1, Math.round(sec / 60)) + " min";
    if (sec < 48 * 3600) return "en " + Math.round(sec / 3600) + " h";
    return "en " + Math.round(sec / 86400) + " días";
  }
  function heroFor(m, short, alt) {
    var passes = m.passes || [], now = Date.now(), p = passes[0], lines, lead;
    if (alt > 30000) {
      lines = [short + " vigila", "el cielo", "siempre."];
      lead = "Está en órbita geoestacionaria a " + Math.round(alt).toLocaleString("es-ES") + " km: no se mueve respecto a la Tierra, así que desde tu estación aparece siempre en el mismo punto del cielo.";
    } else if (!p) {
      lines = ["Sin pases", "de " + short, "a la vista."];
      lead = "No cruza tu cielo con la máscara de elevación actual. Prueba otra estación o baja la máscara en Estación ⚙.";
    } else if (new Date(p.aos_time).getTime() <= now) {
      lines = [short + " está", "sobre tu cielo", "ahora."];
      lead = "Alcanza " + Math.round(p.max_elevation) + "° de elevación y se pierde a las " + hhmm(p.los_time) + " UTC.";
    } else {
      var eta = (new Date(p.aos_time).getTime() - now) / 1000;
      lines = [short + " pasa", "por tu cielo", etaText(eta) + "."];
      lead = "Sale a las " + hhmm(p.aos_time) + " UTC, alcanza " + Math.round(p.max_elevation) + "° de elevación y está a la vista unos " + Math.max(1, Math.round(p.duration_seconds / 60)) + " min.";
    }
    return { lines: lines, lead: lead };
  }
  function buildTimeline(m) {
    var now = Date.now(), html = "";
    (m.passes || []).forEach(function (p, i) {
      var a = new Date(p.aos_time).getTime(), b = new Date(p.los_time).getTime();
      if (a - now > 864e5) return;
      var left = Math.max(0, (a - now) / 864e5 * 100), width = Math.max(.7, (b - Math.max(a, now)) / 864e5 * 100), h = 5 + Math.min(1, p.max_elevation / 90) * 18;
      html += '<div class="bar" style="--i:' + i + ";left:" + left.toFixed(2) + "%;width:" + width.toFixed(2) + "%;height:" + h.toFixed(0) + "px;opacity:" + (p.max_elevation >= 30 ? 1 : .6) + '"></div>';
    });
    track.innerHTML = html + '<div class="now"></div>';
  }
  function syncUi() {
    if (!cur) return;
    liveTxt.textContent = night ? "VISTA NOCTURNA · LUCES DE CIUDADES" : cur.name + " · EN DIRECTO";
    followBtn.hidden = follow || night; followBtn.textContent = "◎ CENTRAR EN " + cur.short.toUpperCase();
    ntag.hidden = !night;
    nightBtn.setAttribute("aria-pressed", night);
    document.body.classList.toggle("night", night);
    pills.forEach(function (o) { o.el.setAttribute("aria-pressed", o.re.test(cur.name)); });
  }
  function setNight(on) {
    if (night === on) return; night = on; nightT = on ? 1 : 0;
    if (on) { follow = false; ensureLights(); flyTo(sunLon() + PI, .36, 1.06, 2.4, .2); }
    else { follow = true; var tg = followTarget(); flyTo(tg[0], tg[1], satZoom(), 2.2, .2); }
    syncUi();
  }
  nightBtn.addEventListener("click", function () { setNight(!night); });
  followBtn.addEventListener("click", function () { follow = true; var tg = followTarget(); flyTo(tg[0], tg[1], satZoom(), 1.6, .12); syncUi(); });

  /* satellite arrives from the app (real API data) */
  function trackFrom(mission) {
    return (mission.track || []).map(function (q) { return { t: q.timestamp, l: q.longitude * PI / 180, p: q.latitude * PI / 180, r: Math.hypot(q.x, q.y, q.z) / 6371 }; });
  }
  var firstSat = true;
  window.addEventListener("satlink:mission", function (ev) {
    var d = ev.detail, m = d.mission, s = m.state; if (!m.track) return;
    station.lat = d.station.lat; station.lon = d.station.lon;
    var changed = !cur || cur.name !== s.name || cur.group !== d.group;
    var serverNow = new Date(s.datetime).getTime(); if (isFinite(serverNow)) serverSkew = serverNow - Date.now();
    var hero = heroFor(m, shortName(s.name), s.altitude_km);
    cur = { name: s.name, group: d.group, short: shortName(s.name), alt: s.altitude_km, track: trackFrom(m), mission: m };
    updateSub();
    if (night && changed) { night = false; nightT = 0; }
    var apply = function () {
      setHero(hero.lines); leadEl.textContent = hero.lead; buildTimeline(m);
      syncUi();
    };
    if (changed) {
      follow = true;
      var tg = followTarget();
      if (firstSat || !document.body.classList.contains("tab-sky")) { L0 = tg[0]; P0 = tg[1]; zoom = satZoom(); cam.on = false; apply(); }
      else {
        if (fx.cam) { heroEl.classList.add("out"); setTimeout(function () { apply(); heroEl.classList.remove("out"); }, 520); } else apply();
        flyTo(tg[0], tg[1], satZoom(), 2.1, .24);
      }
      firstSat = false;
    } else {
      /* same satellite: refresh copy quietly without replaying the entrance animation */
      leadEl.textContent = hero.lead; buildTimeline(m);
      if (hero.lines.join("|") !== lastHeroKey) setHero(hero.lines);
      syncUi();
    }
    lastHeroKey = hero.lines.join("|");
    $("hud-elev").textContent = m.passes && m.passes[0] ? Math.round(m.passes[0].max_elevation) + "°" : "—";
    $("hud-alt").textContent = Math.round(s.altitude_km).toLocaleString("es-ES") + " km";
    $("hud-speed").textContent = s.speed_km_s.toFixed(2) + " km/s";
  });
  var lastHeroKey = "";

  /* quick picks + search */
  var QUICK = [
    { label: "ISS", group: "stations", query: "ISS (ZARYA)", re: /^ISS \(/ },
    { label: "Tiangong", group: "stations", query: "CSS (TIANHE)", re: /^CSS \(/ },
    { label: "Starlink", group: "starlink", query: "STARLINK", re: /^STARLINK/ },
    { label: "NOAA 19", group: "active", query: "NOAA 19", re: /^NOAA 19/ },
    { label: "GOES-16", group: "geo", query: "GOES 16", re: /^GOES 16/ }
  ];
  var pills = [];
  QUICK.forEach(function (qk) {
    var b = document.createElement("button"); b.type = "button"; b.className = "pill"; b.textContent = qk.label; b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", function () { pickQuery(qk.group, qk.query); });
    $("sats").appendChild(b); pills.push({ el: b, re: qk.re });
  });
  /* full catalog browser: category tabs + filter + list */
  var cat = $("catalog"), catList = $("cat-list"), catQ = $("cat-q"), catMore = $("cat-more"), catCount = $("cat-count"), scrimEl = $("scrim");
  var catGroup = "stations", catLimit = 100, catSeq = 0, catTimer = 0, catOpener = null;
  var allBtn = document.createElement("button"); allBtn.type = "button"; allBtn.className = "pill pill-all"; allBtn.textContent = "Ver todos ▾"; allBtn.setAttribute("aria-haspopup", "dialog");
  $("sats").appendChild(allBtn);
  function loadCat() {
    var seq = ++catSeq; catCount.textContent = "Cargando…";
    fetch("/api/catalog?" + new URLSearchParams({ group: catGroup, search: catQ.value.trim(), limit: String(catLimit) })).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (res) {
      if (seq !== catSeq) return;
      var list = res.satellites || [];
      catList.innerHTML = list.map(function (s, k) { return '<li tabindex="0" data-k="' + k + '">' + s.name.replace(/</g, "&lt;") + "<small>NORAD " + s.line1.slice(2, 7).trim() + "</small></li>"; }).join("") || '<li style="cursor:default">Sin resultados</li>';
      catList._items = list;
      catCount.textContent = "Mostrando " + list.length.toLocaleString("es-ES") + " de " + res.total.toLocaleString("es-ES");
      catMore.hidden = res.total <= list.length;
    }).catch(function () { if (seq === catSeq) { catList.innerHTML = ""; catCount.textContent = "No se ha podido cargar este grupo ahora mismo."; catMore.hidden = true; } });
  }
  function openCat() { catOpener = document.activeElement; cat.hidden = false; scrimEl.hidden = false; catQ.value = ""; catLimit = 100; loadCat(); setTimeout(function () { catQ.focus(); }, 30); }
  function closeCat() { cat.hidden = true; scrimEl.hidden = true; if (catOpener && catOpener.focus) catOpener.focus(); }
  allBtn.addEventListener("click", openCat);
  $("cat-close").addEventListener("click", closeCat);
  scrimEl.addEventListener("click", function () { if (!cat.hidden) closeCat(); });
  cat.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); closeCat(); } });
  $("cat-tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-g]"); if (!b) return;
    catGroup = b.dataset.g; catLimit = 100; Array.prototype.forEach.call($("cat-tabs").children, function (x) { x.setAttribute("aria-selected", x === b); }); loadCat();
  });
  catQ.addEventListener("input", function () { catLimit = 100; clearTimeout(catTimer); catTimer = setTimeout(loadCat, 250); });
  catMore.addEventListener("click", function () { catLimit = 500; loadCat(); });
  function catChoose(li) { var s = catList._items && catList._items[+li.dataset.k]; if (!s) return; var g = catGroup; closeCat(); window.SatLink && window.SatLink.select(g, s.name); }
  catList.addEventListener("click", function (e) { var li = e.target.closest("li[data-k]"); if (li) catChoose(li); });
  catList.addEventListener("keydown", function (e) { if (e.key === "Enter") { var li = e.target.closest("li[data-k]"); if (li) catChoose(li); } });

  function pickQuery(group, query) {
    fetch("/api/catalog?" + new URLSearchParams({ group: group, search: query, limit: "5" })).then(function (r) { return r.json(); }).then(function (res) {
      var list = res.satellites || []; if (!list.length) throw new Error("sin resultados");
      var exact = list.find(function (s) { return s.name.toLowerCase() === query.toLowerCase(); }) || list[0];
      window.SatLink && window.SatLink.select(group, exact.name);
    }).catch(function () { window.SatLink && window.SatLink.notify("No se ha podido cargar " + query + " ahora mismo."); });
  }
  var q = $("q"), res = $("results"), hi = 0, shown = [], searchSeq = 0, searchTimer = 0;
  function renderResults() {
    hi = Math.min(hi, Math.max(0, shown.length - 1));
    res.innerHTML = shown.map(function (s, k) { return '<li role="option" id="opt' + k + '" data-k="' + k + '" aria-selected="' + (k === hi) + '">' + s.name.replace(/</g, "&lt;") + "<small>NORAD " + s.id + "</small></li>"; }).join("") || '<li role="option" aria-selected="false" style="cursor:default">Sin resultados</li>';
    res.hidden = false; q.setAttribute("aria-expanded", "true");
  }
  function closeResults() { res.hidden = true; q.setAttribute("aria-expanded", "false"); }
  function runSearch() {
    var term = q.value.trim(), seq = ++searchSeq;
    if (term.length < 2) { shown = QUICK.map(function (k) { return { name: k.query, id: "—", group: k.group }; }); renderResults(); return; }
    Promise.all(["stations", "geo", "active", "starlink"].map(function (grp) {
      return fetch("/api/catalog?" + new URLSearchParams({ group: grp, search: term, limit: "5" })).then(function (r) { return r.ok ? r.json() : { satellites: [] }; })
        .then(function (r) { return r.satellites.map(function (s) { return { name: s.name, id: s.line1.slice(2, 7).trim(), group: grp }; }); }).catch(function () { return []; });
    })).then(function (all) {
      if (seq !== searchSeq) return;
      var seen = {}; shown = [].concat.apply([], all).filter(function (s) { if (seen[s.id]) return false; seen[s.id] = 1; return true; }).slice(0, 10);
      renderResults();
    });
  }
  function choose(k) {
    var s = shown[k]; if (!s) return;
    q.value = ""; q.blur(); closeResults();
    if (s.id === "—") pickQuery(s.group, s.name); else window.SatLink && window.SatLink.select(s.group, s.name);
  }
  q.addEventListener("focus", function () { hi = 0; runSearch(); });
  q.addEventListener("input", function () { hi = 0; clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 200); });
  q.addEventListener("blur", function () { setTimeout(closeResults, 150); });
  q.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { e.preventDefault(); hi = Math.min(shown.length - 1, hi + 1); renderResults(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); hi = Math.max(0, hi - 1); renderResults(); }
    else if (e.key === "Enter") { e.preventDefault(); choose(hi); }
    else if (e.key === "Escape") q.blur();
  });
  res.addEventListener("mousedown", function (e) { e.preventDefault(); var li = e.target.closest("li[data-k]"); if (li) choose(+li.dataset.k); });
  addEventListener("keydown", function (e) {
    if (e.key === "/" && document.activeElement && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.body.classList.contains("tab-sky")) { e.preventDefault(); q.focus(); }
  });

  /* ---------- loop ---------- */
  var starsDirty = true, glow = $("glow"), gx = innerWidth / 2, gy = innerHeight / 2, last = performance.now(), running = true, fc = 0, ft = 0, fpsEl = $("fps"), frameN = 0, Lprev = L0;
  addEventListener("pointermove", function (e) { mouse.x = e.clientX; mouse.y = e.clientY; mouse.nx = e.clientX / innerWidth * 2 - 1; mouse.ny = e.clientY / innerHeight * 2 - 1; if (fx.glow || fx.parallax) wake(); }, { passive: true });
  function frame(now) {
    if (document.hidden) { running = false; return; }
    var dt = Math.min(.05, (now - last) / 1000); last = now; dtGlobal = dt; tt += dt; frameN++;
    var skyTab = document.body.classList.contains("tab-sky");
    if (skyTab) {
      updateCam(dt);
      var dL = L0 - Lprev; Lprev = L0; camOff -= dL; camV += (dL / dt - camV) * (1 - Math.exp(-dt * 10));
    } else { Lprev = L0; camV *= .9; }
    /* parallax follows the pointer with easing on every view; off the home view the starfield is repainted only while it is actually moving (or on tab change, resize, effects toggle) */
    var k = 1 - Math.exp(-dt * 9), moving = false;
    if (fx.parallax) {
      parX += (mouse.nx - parX) * k; parY += (mouse.ny - parY) * k;
      moving = Math.abs(mouse.nx - parX) > .0015 || Math.abs(mouse.ny - parY) > .0015;
      if (moving) starsDirty = true;
    }
    if (fx.stars && (skyTab || starsDirty)) { drawSky(skyTab ? tt : 0); starsDirty = false; }
    if (skyTab) drawGlobe(tt);
    if (fx.glow) { gx += (mouse.x - gx) * .12; gy += (mouse.y - gy) * .12; glow.style.transform = "translate3d(" + gx.toFixed(1) + "px," + gy.toFixed(1) + "px,0)"; }
    fc++; ft += dt; if (ft >= .5) { if (!fxPanel.hidden) fpsEl.textContent = Math.round(fc / ft) + " FPS · " + stars.length + " estrellas · " + dots.length + " puntos · " + lights.length + " luces"; fc = 0; ft = 0; }
    /* idle off the home view: nothing animates there, so stop the loop until something wakes it */
    if (!skyTab && !fx.glow && !moving) { running = false; return; }
    requestAnimationFrame(frame);
  }
  function wake() { if (!running && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); } });
  addEventListener("resize", function () { resize(); starsDirty = true; wake(); });
  window.addEventListener("satlink:tab", function (e) { starsDirty = true; wake(); if (e.detail === "sky") requestAnimationFrame(function () { var s = gc.clientWidth; if (s && gc.width !== Math.round(s * DPR)) { gc.width = s * DPR; gc.height = s * DPR; } }); });

  resize(); applyFx(); requestAnimationFrame(frame);
  window.SatSky = { setNight: setNight, flyToSatellite: function () { follow = true; var tg = followTarget(); flyTo(tg[0], tg[1], satZoom(), 1.6, .12); } };
})();

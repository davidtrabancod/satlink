(() => {
  // Return links: send the visitor back to the console view they were using.
  const allowedViews = new Set(["tracker", "sky", "passes", "rf", "radar"]);
  let lastView = null;
  try { lastView = window.sessionStorage.getItem("satlinkActiveView"); } catch (_) {}
  if (allowedViews.has(lastView)) {
    const returnUrl = `/?view=${encodeURIComponent(lastView)}`;
    document.querySelectorAll("[data-console-return]").forEach((link) => { link.href = returnUrl; });
  }

  // Light static starfield: drawn once, no animation loop.
  const canvas = document.getElementById("sky");
  if (!canvas) return;
  const draw = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = window.innerWidth, h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colors = ["255,255,255", "200,215,255", "255,235,210", "215,255,138"];
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0, n = Math.round(w * h / 2400); i < n; i++) {
      const r = rand() < .08 ? 1.4 : rand() < .4 ? .9 : .6;
      ctx.fillStyle = `rgba(${colors[(rand() * colors.length) | 0]},${(.35 + rand() * .65).toFixed(2)})`;
      ctx.fillRect(rand() * w, rand() * h, r * 1.6, r * 1.6);
    }
  };
  draw();
  let timer = 0;
  window.addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(draw, 200); });
})();

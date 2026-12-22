const NS = "http://www.w3.org/2000/svg";
let uid = 0;

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

// Garis kecil 63 sesi. Kelas "ln" + pathLength=1 dipakai CSS untuk animasi menggambar.
export function sparkline(values, { color = "currentColor", label = "", i = 0, zero = true } = {}) {
  const width = 120, height = 34;
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: "none", class: "spark", role: "img", "aria-label": label });
  svg.style.setProperty("--i", i);
  if (!values.length) return svg;
  const min = Math.min(...values, zero ? 0 : Infinity);
  const max = Math.max(...values, zero ? 0 : -Infinity);
  const span = max - min || 1;
  const x = (k) => (k / (values.length - 1)) * width;
  const y = (v) => height - 2 - ((v - min) / span) * (height - 4);
  if (zero) el("line", { x1: 0, x2: width, y1: y(0), y2: y(0), stroke: "var(--line)", "stroke-width": 1, "vector-effect": "non-scaling-stroke" }, svg);
  el("polyline", {
    class: "ln", pathLength: 1,
    points: values.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" "),
    fill: "none", stroke: color, "stroke-width": 1.8, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke",
  }, svg);
  return svg;
}

// series: [{ name, values: [[label, number]], color, width, dash, label }]
// Garis "tergambar" lewat clipPath yang melebar saat container mendapat kelas is-in.
export function lineChart(container, series, { format = (v) => v.toFixed(1), xLabel = (s) => s, ariaLabel = "", endLabels = false } = {}) {
  const wasIn = container.classList.contains("is-in");
  container.innerHTML = "";
  container.setAttribute("aria-label", ariaLabel);
  const rect = container.getBoundingClientRect();
  const W = Math.max(rect.width, 280);
  const H = Math.max(rect.height, 220);
  const pad = { l: 44, r: endLabels ? (W < 560 ? 92 : 120) : 12, t: 12, b: 28 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}` }, container);
  const all = series.flatMap((s) => s.values.map((p) => p[1]));
  if (!all.length) return;
  let min = Math.min(...all), max = Math.max(...all);
  const m = (max - min) * 0.08 || 1;
  min -= m; max += m;
  const n = Math.max(...series.map((s) => s.values.length));
  const x = (k) => pad.l + (k / Math.max(n - 1, 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);

  const grid = el("g", { class: "grid" }, svg);
  const axis = el("g", { class: "axis" }, svg);
  for (let k = 0; k <= 4; k++) {
    const v = min + ((max - min) * k) / 4;
    el("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }, grid);
    el("text", { x: pad.l - 8, y: y(v) + 4, "text-anchor": "end" }, axis).textContent = format(v);
  }
  const ref = series.reduce((a, s) => (s.values.length > a.values.length ? s : a), series[0]);
  const ticks = Math.min(W < 560 ? 3 : 5, n);
  for (let k = 0; k < ticks; k++) {
    const idx = Math.round((k / Math.max(ticks - 1, 1)) * (n - 1));
    el("text", { x: x(idx), y: H - 8, "text-anchor": k === 0 ? "start" : k === ticks - 1 ? "end" : "middle" }, axis).textContent = xLabel(ref.values[idx]?.[0] ?? "");
  }

  const id = `clip${++uid}`;
  const defs = el("defs", {}, svg);
  const cp = el("clipPath", { id }, defs);
  el("rect", { class: "clip-rect", x: pad.l - 2, y: 0, width: W - pad.l - pad.r + 4, height: H }, cp);
  const lines = el("g", { "clip-path": `url(#${id})` }, svg);
  for (const s of series) {
    el("polyline", {
      class: "series",
      points: s.values.map((p, k) => `${x(k).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" "),
      fill: "none", stroke: s.color, "stroke-width": s.width || 1.5,
      "stroke-dasharray": s.dash || "", "stroke-linejoin": "round", "stroke-linecap": "round",
    }, lines);
  }

  if (endLabels) {
    // Label di ujung garis; jarak minimal 15px agar tidak bertumpuk.
    const labels = series.filter((s) => s.label !== false && s.values.length)
      .map((s) => ({ s, y: y(s.values.at(-1)[1]), xEnd: x(s.values.length - 1) }))
      .sort((a, b) => a.y - b.y);
    for (let k = 1; k < labels.length; k++) labels[k].y = Math.max(labels[k].y, labels[k - 1].y + 15);
    const overflow = labels.length ? labels.at(-1).y - (H - pad.b) : 0;
    if (overflow > 0) labels.forEach((l) => { l.y -= overflow; });
    for (const l of labels) {
      el("circle", { cx: l.xEnd, cy: y(l.s.values.at(-1)[1]), r: (l.s.width || 1.5) + 1.5, fill: l.s.color, class: "end-label" }, svg);
      const t = el("text", { x: W - pad.r + 10, y: l.y + 4, fill: l.s.color, class: "end-label" }, svg);
      t.textContent = `${l.s.name} ${format(l.s.values.at(-1)[1])}`;
    }
  }

  const cursor = el("line", { y1: pad.t, y2: H - pad.b, stroke: "var(--ink-2)", "stroke-dasharray": "2 3", visibility: "hidden" }, svg);
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  container.appendChild(tip);
  svg.addEventListener("pointermove", (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const idx = Math.max(0, Math.min(n - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (n - 1))));
    cursor.setAttribute("x1", x(idx)); cursor.setAttribute("x2", x(idx));
    cursor.setAttribute("visibility", "visible");
    tip.hidden = false;
    tip.innerHTML = `<strong>${xLabel(ref.values[idx]?.[0] ?? "")}</strong><br>` + series
      .filter((s) => s.values[idx])
      .map((s) => `<span style="color:${s.color}">●</span> ${s.name}: ${format(s.values[idx][1])}`).join("<br>");
    const left = (x(idx) / W) * box.width;
    tip.style.left = `${Math.max(4, Math.min(left + 14, box.width - tip.offsetWidth - 4))}px`;
    tip.style.top = "8px";
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; cursor.setAttribute("visibility", "hidden"); });

  // Jika grafik digambar ulang saat sudah terlihat, mainkan lagi animasinya.
  if (wasIn) {
    container.classList.remove("is-in");
    requestAnimationFrame(() => requestAnimationFrame(() => container.classList.add("is-in")));
  }
}

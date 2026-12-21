const NS = "http://www.w3.org/2000/svg";

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

export function sparkline(values, { width = 96, height = 26, color = "currentColor", label = "" } = {}) {
  const svg = el("svg", { viewBox: `0 0 ${width} ${height}`, width, height, class: "spark", role: "img", "aria-label": label });
  if (!values.length) return svg;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const span = max - min || 1;
  const x = (i) => (i / (values.length - 1)) * (width - 2) + 1;
  const y = (v) => height - 2 - ((v - min) / span) * (height - 4);
  el("line", { x1: 0, x2: width, y1: y(0), y2: y(0), stroke: "var(--line)", "stroke-width": 1 }, svg);
  el("polyline", {
    points: values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "),
    fill: "none", stroke: color, "stroke-width": 1.5, "stroke-linejoin": "round",
  }, svg);
  return svg;
}

// series: [{ name, values: [[label, number]], color, width, dash }]
export function lineChart(container, series, { format = (v) => v.toFixed(1), xLabel = (s) => s, ariaLabel = "" } = {}) {
  container.innerHTML = "";
  container.setAttribute("aria-label", ariaLabel);
  const rect = container.getBoundingClientRect();
  const W = Math.max(rect.width, 280);
  const H = Math.max(rect.height, 200);
  const pad = { l: 44, r: 12, t: 10, b: 26 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}` }, container);
  const all = series.flatMap((s) => s.values.map((p) => p[1]));
  if (!all.length) return;
  let min = Math.min(...all), max = Math.max(...all);
  const m = (max - min) * 0.08 || 1;
  min -= m; max += m;
  const n = Math.max(...series.map((s) => s.values.length));
  const x = (i) => pad.l + (i / Math.max(n - 1, 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);

  const grid = el("g", { class: "grid" }, svg);
  const axis = el("g", { class: "axis" }, svg);
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4;
    el("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }, grid);
    const tx = el("text", { x: pad.l - 6, y: y(v) + 4, "text-anchor": "end" }, axis);
    tx.textContent = format(v);
  }
  const ref = series.reduce((a, s) => (s.values.length > a.values.length ? s : a), series[0]);
  const ticks = Math.min(5, n);
  for (let i = 0; i < ticks; i++) {
    const idx = Math.round((i / Math.max(ticks - 1, 1)) * (n - 1));
    const tx = el("text", { x: x(idx), y: H - 6, "text-anchor": i === 0 ? "start" : i === ticks - 1 ? "end" : "middle" }, axis);
    tx.textContent = xLabel(ref.values[idx]?.[0] ?? "");
  }
  for (const s of series) {
    el("polyline", {
      points: s.values.map((p, i) => `${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" "),
      fill: "none", stroke: s.color, "stroke-width": s.width || 1.5,
      "stroke-dasharray": s.dash || "", "stroke-linejoin": "round",
    }, svg);
  }

  const cursor = el("line", { y1: pad.t, y2: H - pad.b, stroke: "var(--muted-line)", visibility: "hidden" }, svg);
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
      .map((s) => `<span style="color:${s.color}">■</span> ${s.name}: ${format(s.values[idx][1])}`).join("<br>");
    const left = (x(idx) / W) * box.width;
    tip.style.left = `${Math.min(left + 12, box.width - tip.offsetWidth - 4)}px`;
    tip.style.top = "8px";
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; cursor.setAttribute("visibility", "hidden"); });
}

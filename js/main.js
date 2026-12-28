// Public contact email. Leave empty to keep the email links hidden.
const EMAIL = "";

if (EMAIL) {
  document.querySelectorAll("[data-mail]").forEach((a) => {
    a.href = "mailto:" + EMAIL;
    a.hidden = false;
  });
}

// Dispatch simulation: a small road network, two hubs and three riders.
// Each new order goes to the rider who can deliver it soonest.
(() => {
  const svg = document.getElementById("map");
  if (!svg) return;

  const COLS = 9, ROWS = 6;
  const PX_PER_MIN = 48;      // riding speed on the map
  const MIN_PER_SEC = 1.7;    // how fast simulated time runs
  const LOAD_MIN = 2;         // time to collect at a hub
  const MAX_OPEN = 6;

  // Fixed seed, so the map looks the same on every visit.
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const nodes = [];
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      nodes.push({
        x: -40 + i * 122 + j * 12 + (rnd() - 0.5) * 44,
        y: 5 + j * 112 - i * 5 + (rnd() - 0.5) * 40,
        out: [],
      });
    }
  }
  const at = (i, j) => j * COLS + i;
  const edges = [];
  const link = (a, b, main) => {
    const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
    const e = { a, b, main, min: d / PX_PER_MIN / (main ? 1.5 : 1) };
    edges.push(e);
    nodes[a].out.push(e);
    nodes[b].out.push(e);
  };
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      // Main roads are never dropped, so every junction stays reachable.
      if (i < COLS - 1 && (j === 2 || rnd() > 0.2)) link(at(i, j), at(i + 1, j), j === 2);
      if (j < ROWS - 1) link(at(i, j), at(i, j + 1), i === 5);
    }
  }
  link(at(1, 4), at(2, 3), true);
  link(at(2, 3), at(3, 2), true);
  link(at(0, 5), at(1, 4), true);

  const path = (from, to) => {
    const cost = nodes.map(() => Infinity), prev = [], done = new Set();
    cost[from] = 0;
    while (!done.has(to)) {
      let u = -1;
      cost.forEach((c, n) => { if (!done.has(n) && (u < 0 || c < cost[u])) u = n; });
      done.add(u);
      for (const e of nodes[u].out) {
        const v = e.a === u ? e.b : e.a;
        if (cost[u] + e.min < cost[v]) { cost[v] = cost[u] + e.min; prev[v] = u; }
      }
    }
    const list = [to];
    while (list[0] !== from) list.unshift(prev[list[0]]);
    return { list, cost: list.map((n) => cost[n]), min: cost[to] };
  };

  const el = (name, attrs, parent, text) => {
    const n = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text) n.textContent = text;
    parent.append(n);
    return n;
  };
  const line = (list) => "M" + list.map((n) => nodes[n].x.toFixed(1) + " " + nodes[n].y.toFixed(1)).join("L");

  const roads = el("g", {}, svg), routes = el("g", {}, svg), marks = el("g", {}, svg), bikes = el("g", {}, svg);
  [...edges].sort((a, b) => a.main - b.main)
    .forEach((e) => el("path", { d: line([e.a, e.b]), class: "st" + (e.main ? " main" : "") }, roads));

  const hubs = [at(3, 2), at(6, 3)];
  hubs.forEach((n) => {
    const g = el("g", { class: "hub", transform: `translate(${nodes[n].x} ${nodes[n].y})` }, marks);
    el("rect", { x: -24, y: -14, width: 48, height: 28, rx: 6 }, g);
    el("text", { y: 5 }, g, "Hub");
  });

  const list = document.getElementById("riders"), call = document.getElementById("call");
  const riders = [["A", at(2, 1)], ["B", at(5, 4)], ["C", at(7, 1)]].map(([name, node]) => {
    const li = document.createElement("li");
    li.innerHTML = `<b>Free</b><span>Rider ${name}</span>`;
    list.append(li);
    const g = el("g", { class: "bike" }, bikes);
    el("circle", { r: 14 }, g);
    el("text", { y: 5 }, g, name);
    return { name, node, freeAt: 0, legs: [], g, li };
  });

  let now = 0, count = 0, open = [], frame = 0, last = 0;

  const place = (r) => {
    let x = nodes[r.node].x, y = nodes[r.node].y;
    const leg = r.legs.find((l) => now < l.end);
    if (leg) {
      const t = Math.max(0, now - leg.start), c = leg.p.cost, n = leg.p.list;
      let k = c.findIndex((v) => v > t);
      if (k < 0) k = n.length;
      const a = nodes[n[Math.max(0, k - 1)]], b = nodes[n[Math.min(k, n.length - 1)]];
      const span = k > 0 && k < n.length ? (t - c[k - 1]) / (c[k] - c[k - 1]) : 0;
      x = a.x + (b.x - a.x) * span;
      y = a.y + (b.y - a.y) * span;
    }
    r.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  };

  const quote = (r, dest) => hubs.map((hub) => {
    const start = Math.max(now, r.freeAt);
    const go = path(r.node, hub), drop = path(hub, dest);
    const collect = start + go.min + LOAD_MIN;
    return { r, start, go, drop, collect, end: collect + drop.min };
  }).sort((a, b) => a.end - b.end)[0];

  const order = (dest) => {
    if (open.length >= MAX_OPEN) {
      call.textContent = "All riders are busy. Wait for a drop, then try again.";
      return;
    }
    const id = ++count;
    const quotes = riders.map((r) => quote(r, dest));
    const best = quotes.reduce((a, b) => (b.end < a.end ? b : a));
    quotes.forEach((q) => {
      q.r.li.classList.toggle("won", q === best);
      q.r.li.firstChild.textContent = Math.max(1, Math.round(q.end - now)) + " min";
    });
    call.textContent = `Order ${id} goes to Rider ${best.r.name}, who can get there first.`;

    best.r.legs.push({ p: best.go, start: best.start, end: best.collect }, { p: best.drop, start: best.collect, end: best.end });
    best.r.node = dest;
    best.r.freeAt = best.end;

    const g = el("g", { class: "drop", transform: `translate(${nodes[dest].x} ${nodes[dest].y})` }, marks);
    el("circle", { r: 13 }, g);
    el("text", { y: 5 }, g, String(id));
    open.push({
      id, dest, end: best.end, rider: best.r,
      els: [g, el("path", { d: line(best.go.list), class: "approach" }, routes), el("path", { d: line(best.drop.list), class: "route" }, routes)],
    });
    run();
  };

  const step = (mins) => {
    now += mins;
    riders.forEach((r) => { r.legs = r.legs.filter((l) => now < l.end); place(r); });
    open = open.filter((o) => {
      if (now < o.end) return true;
      o.els.forEach((e) => e.remove());
      call.textContent = `Order ${o.id} delivered by Rider ${o.rider.name}.`;
      return false;
    });
    if (!open.length) {
      riders.forEach((r) => { r.li.classList.remove("won"); r.li.firstChild.textContent = "Free"; });
      call.textContent += " Tap the map to place another.";
    }
  };

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const run = () => {
    if (frame || !open.length) return;
    if (still) {
      frame = setInterval(() => { step(3); if (!open.length) { clearInterval(frame); frame = 0; } }, 1500);
      return;
    }
    last = performance.now();
    const tick = (t) => {
      const dt = Math.min(Math.max(t - last, 0), 60);
      last = t;
      step((dt / 1000) * MIN_PER_SEC);
      frame = open.length ? requestAnimationFrame(tick) : 0;
    };
    frame = requestAnimationFrame(tick);
  };

  // Orders can only land on junctions that are clearly inside the map.
  const spots = nodes.map((n, i) => i)
    .filter((i) => nodes[i].x > 60 && nodes[i].x < 840 && nodes[i].y > 40 && nodes[i].y < 500 && !hubs.includes(i));
  const freeSpots = () => {
    const box = svg.getBoundingClientRect(), m = svg.getScreenCTM();
    return spots.filter((i) => {
      const x = nodes[i].x * m.a + m.e;
      return x > box.left + 20 && x < box.right - 20 && !open.some((o) => o.dest === i);
    });
  };

  svg.addEventListener("click", (ev) => {
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const d = (i) => Math.hypot(nodes[i].x - p.x, nodes[i].y - p.y);
    order(freeSpots().reduce((a, b) => (d(b) < d(a) ? b : a)));
  });
  document.getElementById("add").addEventListener("click", () => {
    const f = freeSpots();
    order(f[Math.floor(Math.random() * f.length)]);
  });

  riders.forEach(place);
  order(at(4, 4));
  order(at(6, 1));
})();

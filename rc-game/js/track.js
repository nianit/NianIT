/* Bangeometri: spline, hopp, markhöjd och närmaste-punkt-sökning. Ingen DOM här. */
(function (RC) {
  'use strict';

  function crPoint(p0, p1, p2, p3, t) {
    // Centripetal Catmull-Rom (Barry-Goldman)
    const d = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    const tt = t1 + (t2 - t1) * t;
    const l = (a, b, ta, tb) => [
      ((tb - tt) * a[0] + (tt - ta) * b[0]) / (tb - ta),
      ((tb - tt) * a[1] + (tt - ta) * b[1]) / (tb - ta)
    ];
    const A1 = l(p0, p1, t0, t1), A2 = l(p1, p2, t1, t2), A3 = l(p2, p3, t2, t3);
    const B1 = l(A1, A2, t0, t2), B2 = l(A2, A3, t1, t3);
    return l(B1, B2, t1, t2);
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function buildTrack(def) {
    const cp = def.points, n = cp.length;
    // 1. Tät sampling
    const dense = [];
    for (let i = 0; i < n; i++) {
      const p0 = cp[(i - 1 + n) % n], p1 = cp[i], p2 = cp[(i + 1) % n], p3 = cp[(i + 2) % n];
      for (let k = 0; k < 24; k++) dense.push(crPoint(p0, p1, p2, p3, k / 24));
    }
    // 2. Omsampling med jämn båglängd
    const cum = [0];
    for (let i = 0; i < dense.length; i++) {
      const a = dense[i], b = dense[(i + 1) % dense.length];
      cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const length = cum[dense.length];
    const N = Math.round(length / 0.25);
    const ds = length / N;
    const pts = [];
    let j = 0;
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      while (cum[j + 1] < s) j++;
      const a = dense[j], b = dense[(j + 1) % dense.length];
      const f = (s - cum[j]) / (cum[j + 1] - cum[j]);
      pts.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, s: s });
    }
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N], p = pts[i];
      let tx = b.x - a.x, ty = b.y - a.y;
      const l = Math.hypot(tx, ty);
      tx /= l; ty /= l;
      p.tx = tx; p.ty = ty;
      p.nx = -ty; p.ny = tx; // normal ("vänster" i världskoordinater)
    }
    for (let i = 0; i < N; i++) {
      const a = pts[(i - 2 + N) % N], b = pts[(i + 2) % N];
      const cross = a.tx * b.ty - a.ty * b.tx;
      pts[i].k = Math.asin(Math.max(-1, Math.min(1, cross))) / (4 * ds); // krökning
    }

    const T = {
      id: def.id, name: def.name, surface: def.surface, climate: def.climate,
      pts: pts, N: N, ds: ds, length: length, halfWidth: def.width / 2,
      features: [], props: [], bounds: null
    };

    // 3. Hopp, placerade via närmaste punkt på banan
    for (const f of def.features) {
      const near = globalNearest(T, f.at[0], f.at[1]);
      const g = Object.assign({}, f);
      if (f.type === 'table') {
        g.len = f.up + f.top + f.down;
      } else if (f.type === 'rollers') {
        g.len = f.n * f.spacing;
      }
      g.s0 = (pts[near].s - g.len / 2 + length) % length;
      T.features.push(g);
    }
    for (let i = 0; i < N; i++) pts[i].h = heightAtS(T, pts[i].s);

    // 4. Kantpunkter för rendering
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const p of pts) {
      p.lx = p.x + p.nx * T.halfWidth; p.ly = p.y + p.ny * T.halfWidth;
      p.rx = p.x - p.nx * T.halfWidth; p.ry = p.y - p.ny * T.halfWidth;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    T.bounds = { minX: minX, minY: minY, maxX: maxX, maxY: maxY };

    // 5. Dekor
    const rnd = mulberry(def.seed || 7);
    const clear = (x, y, margin) => {
      const i = globalNearest(T, x, y);
      return Math.hypot(pts[i].x - x, pts[i].y - y) > T.halfWidth + margin;
    };
    for (const p of (def.props || [])) T.props.push(Object.assign({}, p));
    let tries = 0;
    while (T.props.filter(p => p.type === 'tree').length < 46 && tries++ < 4000) {
      const x = minX - 14 + rnd() * (maxX - minX + 28), y = minY - 14 + rnd() * (maxY - minY + 28);
      // Höga träd bara på bortre sidorna – närmast kameran skulle de skymma banan
      if (!(x < minX - 3 || y < minY - 3) || x > maxX + 6 || y > maxY + 6) continue;
      if (T.props.some(p => Math.hypot(p.x - x, p.y - y) < 3.2)) continue;
      T.props.push({ type: 'tree', x: x, y: y, size: 0.8 + rnd() * 0.7, kind: rnd() < 0.45 ? 'pine' : 'round', tone: rnd() });
    }
    tries = 0;
    let bushes = 0;
    while (bushes < 26 && tries++ < 4000) {
      const x = minX - 6 + rnd() * (maxX - minX + 12), y = minY - 6 + rnd() * (maxY - minY + 12);
      if (!clear(x, y, 1.6)) continue;
      if (T.props.some(p => Math.hypot(p.x - x, p.y - y) < 2.2)) continue;
      T.props.push({ type: 'bush', x: x, y: y, size: 0.5 + rnd() * 0.5, tone: rnd() });
      bushes++;
    }
    T.tufts = [];
    for (let i = 0; i < 900; i++) {
      const x = minX - 16 + rnd() * (maxX - minX + 32), y = minY - 16 + rnd() * (maxY - minY + 32);
      if (!clear(x, y, 0.5)) continue;
      const r = rnd();
      T.tufts.push({ x: x, y: y, kind: r < 0.12 ? 'flowerW' : r < 0.2 ? 'flowerY' : r < 0.6 ? 'dark' : 'light', size: 0.6 + rnd() * 0.8 });
    }
    T.puddles = [];
    for (let i = 0; i < 16; i++) {
      const p = pts[Math.floor(rnd() * N)];
      if (p.h > 0.02) continue;
      const off = (rnd() - 0.5) * T.halfWidth * 1.3;
      T.puddles.push({ x: p.x + p.nx * off, y: p.y + p.ny * off, r: 0.35 + rnd() * 0.5, rot: rnd() * 3 });
    }
    T.start = { x: pts[0].x, y: pts[0].y, heading: Math.atan2(pts[0].ty, pts[0].tx) };
    return T;
  }

  function featureHeight(f, u) {
    // u = sträcka in i hoppet
    if (u < 0 || u > f.len) return 0;
    if (f.type === 'table') {
      if (u < f.up) return f.h * Math.pow(u / f.up, 1.6);                // läpp i toppen ger luft
      if (u < f.up + f.top) return f.h;
      const t = 1 - (u - f.up - f.top) / f.down;
      return f.h * Math.pow(t, 1.6);
    }
    if (f.type === 'rollers') {
      const t = (u % f.spacing) / f.spacing;
      const sn = Math.sin(Math.PI * t);
      return f.h * sn * sn;
    }
    return 0;
  }

  function heightAtS(T, s) {
    let h = 0;
    for (const f of T.features) {
      let u = s - f.s0;
      if (u < 0) u += T.length;
      h += featureHeight(f, u);
    }
    return h;
  }

  function globalNearest(T, x, y) {
    let best = 0, bd = 1e18;
    const pts = T.pts;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i].x - x, dy = pts[i].y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /* Närmaste banpunkt. hint = förra index (lokal sökning) eller -1 (global). */
  function locate(T, x, y, hint, win) {
    const pts = T.pts, N = T.N;
    let best;
    if (hint == null || hint < 0) {
      best = globalNearest(T, x, y);
    } else {
      best = hint;
      let bd = 1e18;
      const w = win || 24;
      for (let k = -w; k <= w; k++) {
        const i = ((hint + k) % N + N) % N;
        const dx = pts[i].x - x, dy = pts[i].y - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    }
    const p = pts[best];
    const dx = x - p.x, dy = y - p.y;
    const along = dx * p.tx + dy * p.ty;
    return { i: best, d: dx * p.nx + dy * p.ny, s: p.s + along, p: p };
  }

  function groundHeight(T, loc) {
    const ad = Math.abs(loc.d), hw = T.halfWidth;
    if (ad > hw + 0.7) return 0;
    let h = heightAtS(T, ((loc.s % T.length) + T.length) % T.length);
    if (ad > hw) { const t = 1 - (ad - hw) / 0.7; h *= t * t * (3 - 2 * t); }
    return h;
  }

  /* ---------- Banor ---------- */
  const TRACKS = {
    jonsered: {
      id: 'jonsered',
      name: 'Jonsered',
      surface: 'lera',
      width: 3.3,
      seed: 11,
      // Väderprofil för Göteborgstrakten: ombytligt, ofta blött
      climate: {
        phase: [40, 75],
        kinds: { sol: 3, halvklart: 3, mulet: 3, duggregn: 2, regn: 2 }
      },
      // OBS: ungefärlig layout – byts mot riktig när drönarbild/banskiss finns
      points: [
        [10, 25], [22, 25], [35, 25], [40.5, 21.5], [41, 15.5], [37.6, 12.6], [31, 13.9], [26.8, 17.8],
        [21, 19.6], [16, 17.5], [14, 13], [17.5, 9.2], [24.5, 8.9], [29, 8.5], [33.7, 8.2], [35.36, 7.51], [36.05, 5.85],
        [35.36, 4.19], [33.7, 3.5], [29, 3.4], [20, 3.4], [11, 3.6], [6.6, 4.9], [5.4, 8], [6.9, 11.6], [5.4, 15.2],
        [3.9, 20], [5.6, 24]
      ],
      features: [
        { type: 'table', at: [27, 25], up: 2.6, top: 3.2, down: 2.8, h: 0.4 },
        { type: 'table', at: [41, 18.5], up: 1.4, top: 0.0, down: 1.6, h: 0.22 },
        { type: 'rollers', at: [24.5, 3.4], n: 3, spacing: 2.3, h: 0.2 },
        { type: 'table', at: [14, 3.5], up: 2.2, top: 2.2, down: 2.4, h: 0.34 },
        { type: 'table', at: [18.5, 19], up: 1.3, top: 0.0, down: 1.5, h: 0.2 }
      ],
      props: [
        { type: 'stand', x: 22, y: -3.2 },
        { type: 'house', x: 34, y: -4.5 },
        { type: 'tent', x: 6, y: -3.5, color: '#e8734a' },
        { type: 'tent', x: 10.5, y: -4.2, color: '#4a9fd8' },
        { type: 'tent', x: -3.5, y: 6, color: '#f0c648' },
        { type: 'tent', x: -4.2, y: 11, color: '#6cbf6c' }
      ]
    }
  };

  RC.Track = {
    TRACKS: TRACKS, build: buildTrack, locate: locate, groundHeight: groundHeight,
    heightAtS: heightAtS, mulberry: mulberry
  };
})(globalThis.RC = globalThis.RC || {});

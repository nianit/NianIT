/* Isometrisk rendering på Canvas 2D. Allt ritas i "iso-meter" under en enda transform. */
(function (RC) {
  'use strict';
  const IX = 0.8, IY = 0.4, IZ = 0.9;
  const ix = (x, y) => (x - y) * IX;
  const iy = (x, y, z) => (x + y) * IY - (z || 0) * IZ;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function mix(c1, c2, t) {
    return 'rgb(' + Math.round(lerp(c1[0], c2[0], t)) + ',' + Math.round(lerp(c1[1], c2[1], t)) + ',' + Math.round(lerp(c1[2], c2[2], t)) + ')';
  }

  const COL = {
    grass: '#8fbf6a', grassStripe: '#98c672', tuftDark: '#6ea653', tuftLight: '#b6da8c',
    clayDry: [207, 162, 115], clayWet: [128, 93, 62],
    edgeDry: [171, 128, 86], edgeWet: [98, 70, 46],
    wallDry: [146, 105, 68], wallWet: [84, 60, 40],
    pipe: '#f7f3ea', pipeRed: '#e2573f', pipeShade: 'rgba(60,40,20,0.28)'
  };

  /* ---------- Statisk bangeometri -> Path2D ---------- */
  function buildPaths(T) {
    const pts = T.pts, N = T.N, G = {};
    const loop = (fx, fy, z) => {
      const p = new Path2D();
      for (let i = 0; i < N; i++) {
        const q = pts[i], X = ix(q[fx], q[fy]), Y = iy(q[fx], q[fy], z ? q.h + z : q.h);
        if (i === 0) p.moveTo(X, Y); else p.lineTo(X, Y);
      }
      p.closePath();
      return p;
    };
    G.left = loop('lx', 'ly', 0); G.right = loop('rx', 'ry', 0);
    G.pipeL = loop('lx', 'ly', 0.05); G.pipeR = loop('rx', 'ry', 0.05);
    G.center = loop('x', 'y', 0);
    G.top = new Path2D(); G.top.addPath(G.left); G.top.addPath(G.right);
    // Platt skugga/kant under banan
    G.flat = new Path2D();
    for (const e of [['lx', 'ly'], ['rx', 'ry']]) {
      for (let i = 0; i < N; i++) {
        const q = pts[i], X = ix(q[e[0]], q[e[1]]), Y = iy(q[e[0]], q[e[1]], 0);
        if (i === 0) G.flat.moveTo(X, Y); else G.flat.lineTo(X, Y);
      }
      G.flat.closePath();
    }
    // Väggar på hopp + ljus/skugga per segment
    G.walls = new Path2D();
    G.shade = [];
    const buckets = {};
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[(i + 1) % N];
      if (a.h < 0.004 && b.h < 0.004) continue;
      for (const e of [['lx', 'ly'], ['rx', 'ry']]) {
        G.walls.moveTo(ix(a[e[0]], a[e[1]]), iy(a[e[0]], a[e[1]], a.h));
        G.walls.lineTo(ix(b[e[0]], b[e[1]]), iy(b[e[0]], b[e[1]], b.h));
        G.walls.lineTo(ix(b[e[0]], b[e[1]]), iy(b[e[0]], b[e[1]], 0));
        G.walls.lineTo(ix(a[e[0]], a[e[1]]), iy(a[e[0]], a[e[1]], 0));
        G.walls.closePath();
      }
      const slope = (b.h - a.h) / T.ds;
      // Ljus från vänster-bak: ytor som lutar mot ljuset blir ljusare
      const lit = -slope * (a.tx * -0.55 + a.ty * -0.75) * 1.6 + (a.h + b.h) * 0.12;
      const q = clamp(Math.round(lit * 6), -5, 5);
      if (q === 0) continue;
      const key = String(q);
      if (!buckets[key]) buckets[key] = new Path2D();
      const p = buckets[key];
      p.moveTo(ix(a.lx, a.ly), iy(a.lx, a.ly, a.h));
      p.lineTo(ix(b.lx, b.ly), iy(b.lx, b.ly, b.h));
      p.lineTo(ix(b.rx, b.ry), iy(b.rx, b.ry, b.h));
      p.lineTo(ix(a.rx, a.ry), iy(a.rx, a.ry, a.h));
      p.closePath();
    }
    for (const k in buckets) {
      const q = +k;
      G.shade.push({ path: buckets[k], style: q > 0 ? 'rgba(255,238,200,' + (q * 0.07) + ')' : 'rgba(50,25,5,' + (-q * 0.075) + ')' });
    }
    // Småsten/textur
    const rnd = RC.Track.mulberry(99);
    G.specD = new Path2D(); G.specL = new Path2D();
    for (let i = 0; i < 700; i++) {
      const q = pts[Math.floor(rnd() * N)], o = (rnd() * 2 - 1) * T.halfWidth * 0.92;
      const x = q.x + q.nx * o, y = q.y + q.ny * o, r = 0.025 + rnd() * 0.035;
      const p = rnd() < 0.5 ? G.specD : G.specL;
      p.moveTo(ix(x, y) + r, iy(x, y, q.h));
      p.ellipse(ix(x, y), iy(x, y, q.h), r, r * 0.5, 0, 0, 6.3);
    }
    // Startlinje (schackrutor)
    G.checkA = new Path2D(); G.checkB = new Path2D();
    const s0 = pts[0], cols = 10, cw = T.halfWidth * 2 / cols, rw = 0.3;
    for (let r = 0; r < 2; r++) for (let c = 0; c < cols; c++) {
      const p = (r + c) % 2 ? G.checkA : G.checkB;
      const o0 = -T.halfWidth + c * cw, o1 = o0 + cw, a0 = (r - 1) * rw, a1 = a0 + rw;
      const cx = (o, a) => s0.x + s0.nx * o + s0.tx * a, cy = (o, a) => s0.y + s0.ny * o + s0.ty * a;
      p.moveTo(ix(cx(o0, a0), cy(o0, a0)), iy(cx(o0, a0), cy(o0, a0), 0));
      p.lineTo(ix(cx(o1, a0), cy(o1, a0)), iy(cx(o1, a0), cy(o1, a0), 0));
      p.lineTo(ix(cx(o1, a1), cy(o1, a1)), iy(cx(o1, a1), cy(o1, a1), 0));
      p.lineTo(ix(cx(o0, a1), cy(o0, a1)), iy(cx(o0, a1), cy(o0, a1), 0));
      p.closePath();
    }
    // Minikarta (uppifrån)
    G.mini = new Path2D();
    for (let i = 0; i < N; i += 2) { if (i === 0) G.mini.moveTo(pts[i].x, pts[i].y); else G.mini.lineTo(pts[i].x, pts[i].y); }
    G.mini.closePath();
    return G;
  }

  /* ---------- Hjälpritare ---------- */
  function box(ctx, x, y, w, d, z0, z1, cTop, cL, cR) {
    // +y-sidan (vänster på skärmen) och +x-sidan (höger) syns
    const x1 = x + w, y1 = y + d;
    ctx.fillStyle = cL;
    ctx.beginPath();
    ctx.moveTo(ix(x, y1), iy(x, y1, z0)); ctx.lineTo(ix(x1, y1), iy(x1, y1, z0));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z1)); ctx.lineTo(ix(x, y1), iy(x, y1, z1)); ctx.fill();
    ctx.fillStyle = cR;
    ctx.beginPath();
    ctx.moveTo(ix(x1, y), iy(x1, y, z0)); ctx.lineTo(ix(x1, y1), iy(x1, y1, z0));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z1)); ctx.lineTo(ix(x1, y), iy(x1, y, z1)); ctx.fill();
    ctx.fillStyle = cTop;
    ctx.beginPath();
    ctx.moveTo(ix(x, y), iy(x, y, z1)); ctx.lineTo(ix(x1, y), iy(x1, y, z1));
    ctx.lineTo(ix(x1, y1), iy(x1, y1, z1)); ctx.lineTo(ix(x, y1), iy(x, y1, z1)); ctx.fill();
  }
  function poly(ctx, pts3, style) {
    ctx.fillStyle = style;
    ctx.beginPath();
    for (let i = 0; i < pts3.length; i++) {
      const p = pts3[i], X = ix(p[0], p[1]), Y = iy(p[0], p[1], p[2]);
      if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    }
    ctx.fill();
  }
  function blob(ctx, x, y, z, r, style) {
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.arc(ix(x, y), iy(x, y, z), r, 0, 6.3);
    ctx.fill();
  }
  function shadow(ctx, x, y, rx, a) {
    ctx.fillStyle = 'rgba(30,50,20,' + (a || 0.2) + ')';
    ctx.beginPath();
    ctx.ellipse(ix(x, y) + rx * 0.35, iy(x, y, 0) + rx * 0.12, rx, rx * 0.5, 0, 0, 6.3);
    ctx.fill();
  }
  function person(ctx, x, y, z, shirt, t) {
    const bob = Math.sin(t * 2 + x * 3) * 0.015;
    ctx.strokeStyle = '#3d4a5c'; ctx.lineWidth = 0.09; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ix(x, y) - 0.05, iy(x, y, z)); ctx.lineTo(ix(x, y) - 0.05, iy(x, y, z + 0.5));
    ctx.moveTo(ix(x, y) + 0.05, iy(x, y, z)); ctx.lineTo(ix(x, y) + 0.05, iy(x, y, z + 0.5));
    ctx.stroke();
    ctx.strokeStyle = shirt; ctx.lineWidth = 0.26;
    ctx.beginPath();
    ctx.moveTo(ix(x, y), iy(x, y, z + 0.55)); ctx.lineTo(ix(x, y), iy(x, y, z + 0.92 + bob));
    ctx.stroke();
    blob(ctx, x, y, z + 1.2 + bob, 0.13, '#f1c9a0');
  }

  const TREE_GREENS = [['#4f8f4f', '#5fa35a', '#79bb6c'], ['#5a9a4c', '#6fb062', '#8fca78'], ['#6a9a48', '#84b35a', '#a6cd74']];
  function drawProp(ctx, p, env) {
    const t = env.time;
    if (p.type === 'tree') {
      const s = p.size, sway = Math.sin(t * 0.9 + p.x) * 0.04 * (1 + env.rain);
      shadow(ctx, p.x, p.y, 1.1 * s, 0.22);
      ctx.strokeStyle = '#7a5536'; ctx.lineWidth = 0.22 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ix(p.x, p.y), iy(p.x, p.y, 0)); ctx.lineTo(ix(p.x, p.y), iy(p.x, p.y, 1.3 * s)); ctx.stroke();
      if (p.kind === 'pine') {
        const X = ix(p.x, p.y);
        const cols = ['#3c7650', '#458558', '#4f9462'];
        for (let k = 0; k < 3; k++) {
          const zb = (0.7 + k * 0.85) * s, zt = zb + 1.5 * s, w = (1.15 - k * 0.28) * s;
          ctx.fillStyle = cols[k];
          ctx.beginPath();
          ctx.moveTo(X - w, iy(p.x, p.y, zb)); ctx.lineTo(X + sway * (k + 1), iy(p.x, p.y, zt));
          ctx.lineTo(X + w, iy(p.x, p.y, zb)); ctx.quadraticCurveTo(X, iy(p.x, p.y, zb) + w * 0.35, X - w, iy(p.x, p.y, zb));
          ctx.fill();
        }
      } else {
        const g = TREE_GREENS[Math.floor(p.tone * 3) % 3];
        const X = ix(p.x, p.y) + sway;
        ctx.fillStyle = g[0]; ctx.beginPath(); ctx.arc(X, iy(p.x, p.y, 1.8 * s), 1.05 * s, 0, 6.3); ctx.fill();
        ctx.fillStyle = g[1]; ctx.beginPath(); ctx.arc(X - 0.2 * s, iy(p.x, p.y, 2.25 * s), 0.85 * s, 0, 6.3); ctx.fill();
        ctx.fillStyle = g[2]; ctx.beginPath(); ctx.arc(X - 0.38 * s, iy(p.x, p.y, 2.6 * s), 0.5 * s, 0, 6.3); ctx.fill();
      }
    } else if (p.type === 'bush') {
      const s = p.size, g = TREE_GREENS[Math.floor(p.tone * 3) % 3];
      shadow(ctx, p.x, p.y, 0.7 * s, 0.18);
      blob(ctx, p.x, p.y, 0.3 * s, 0.55 * s, g[0]);
      blob(ctx, p.x - 0.15, p.y + 0.1, 0.5 * s, 0.4 * s, g[1]);
      blob(ctx, p.x - 0.25, p.y + 0.1, 0.62 * s, 0.2 * s, g[2]);
    } else if (p.type === 'tent') {
      const x = p.x, y = p.y, w = 3;
      shadow(ctx, x + w / 2, y + w / 2, 2.2, 0.2);
      ctx.strokeStyle = '#d9d9d9'; ctx.lineWidth = 0.07;
      ctx.beginPath();
      for (const c of [[0, 0], [w, 0], [0, w], [w, w]]) {
        ctx.moveTo(ix(x + c[0], y + c[1]), iy(x + c[0], y + c[1], 0)); ctx.lineTo(ix(x + c[0], y + c[1]), iy(x + c[0], y + c[1], 2));
      }
      ctx.stroke();
      // bord med bil på
      box(ctx, x + 0.6, y + 1.1, 1.8, 0.8, 0.7, 0.78, '#e9dcc3', '#b89b74', '#cdb38b');
      const apex = [x + w / 2, y + w / 2, 3];
      poly(ctx, [[x, y, 2], [x + w, y, 2], apex], '#ffffff');
      poly(ctx, [[x, y, 2], [x, y + w, 2], apex], p.color);
      poly(ctx, [[x, y + w, 2], [x + w, y + w, 2], apex], p.color);
      poly(ctx, [[x + w, y, 2], [x + w, y + w, 2], apex], '#fbf7ee');
      box(ctx, x, y, w, w, 1.82, 2.0, 'rgba(0,0,0,0)', p.color, '#fbf7ee');
    } else if (p.type === 'house') {
      const x = p.x, y = p.y, w = 6, d = 4, h = 2.5;
      shadow(ctx, x + w / 2 + 0.6, y + d / 2 + 0.6, 4.2, 0.22);
      box(ctx, x, y, w, d, 0, h, '#8e3a2e', '#a8402f', '#b84a36');
      // vita knutar och fönster
      const lit = env.cloud > 0.6;
      const win = lit ? '#ffd97a' : '#cfe6f2';
      for (const wx of [1, 3.6]) {
        poly(ctx, [[x + wx - 0.1, y + d, 0.95], [x + wx + 1.3, y + d, 0.95], [x + wx + 1.3, y + d, 2.05], [x + wx - 0.1, y + d, 2.05]], '#fbf7ee');
        poly(ctx, [[x + wx, y + d, 1.05], [x + wx + 1.2, y + d, 1.05], [x + wx + 1.2, y + d, 1.95], [x + wx, y + d, 1.95]], win);
      }
      poly(ctx, [[x + w, y + 1.5, 0], [x + w, y + 2.5, 0], [x + w, y + 2.5, 1.9], [x + w, y + 1.5, 1.9]], '#fbf7ee');
      poly(ctx, [[x + w, y + 1.6, 0], [x + w, y + 2.4, 0], [x + w, y + 2.4, 1.8], [x + w, y + 1.6, 1.8]], '#6b4a33');
      for (const c of [[0, d], [w, d], [w, 0]]) {
        ctx.strokeStyle = '#fbf7ee'; ctx.lineWidth = 0.14;
        ctx.beginPath(); ctx.moveTo(ix(x + c[0], y + c[1]), iy(x + c[0], y + c[1], 0)); ctx.lineTo(ix(x + c[0], y + c[1]), iy(x + c[0], y + c[1], h)); ctx.stroke();
      }
      // sadeltak, nock längs x
      const o = 0.35, r = h + 1.5, my = y + d / 2;
      poly(ctx, [[x + w, y - o, h - 0.1], [x + w, y + d + o, h - 0.1], [x + w, my, r]], '#b84a36');
      poly(ctx, [[x - o, y + d + o, h - 0.15], [x + w + o, y + d + o, h - 0.15], [x + w + o, my, r], [x - o, my, r]], '#4a4f57');
      poly(ctx, [[x - o, y - o, h - 0.15], [x + w + o, y - o, h - 0.15], [x + w + o, my, r], [x - o, my, r]], '#5d636d');
      poly(ctx, [[x - o, y + d + o, h - 0.15], [x + w + o, y + d + o, h - 0.15], [x + w + o, my, r], [x - o, my, r]], '#4a4f57');
      box(ctx, x + 1.2, my - 0.3, 0.6, 0.6, r - 0.6, r + 0.5, '#7b5b4a', '#8e3a2e', '#a8402f');
      if (lit) {
        ctx.globalCompositeOperation = 'lighter';
        for (const wx of [1.6, 4.2]) {
          const gx = ix(x + wx, y + d), gy = iy(x + wx, y + d, 1.3);
          const gr = ctx.createRadialGradient(gx, gy, 0, gx, gy, 2.4);
          gr.addColorStop(0, 'rgba(255,200,90,0.35)'); gr.addColorStop(1, 'rgba(255,200,90,0)');
          ctx.fillStyle = gr; ctx.fillRect(gx - 2.4, gy - 2.4, 4.8, 4.8);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    } else if (p.type === 'stand') {
      // Förarställning
      const x = p.x - 4.5, y = p.y - 1, w = 9, d = 2, z = 1.7;
      shadow(ctx, x + w / 2 + 0.8, y + d / 2 + 0.8, 5.2, 0.2);
      ctx.strokeStyle = '#8a6a48'; ctx.lineWidth = 0.16;
      ctx.beginPath();
      for (let k = 0; k <= 3; k++) for (const dy of [0.1, d - 0.1]) {
        const px = x + 0.15 + k * (w - 0.3) / 3;
        ctx.moveTo(ix(px, y + dy), iy(px, y + dy, 0)); ctx.lineTo(ix(px, y + dy), iy(px, y + dy, z));
      }
      ctx.stroke();
      box(ctx, x, y, w, d, z - 0.18, z, '#d8b98c', '#a98558', '#be9a6a');
      const shirts = ['#e8734a', '#4a9fd8', '#f0c648', '#6cbf6c', '#c97bd1', '#f4f1ea'];
      for (let k = 0; k < 6; k++) person(ctx, x + 0.9 + k * 1.45, y + 1.2, z, shirts[k], t);
      // räcke mot banan
      ctx.strokeStyle = '#8a6a48'; ctx.lineWidth = 0.09;
      ctx.beginPath();
      ctx.moveTo(ix(x, y + d), iy(x, y + d, z + 0.9)); ctx.lineTo(ix(x + w, y + d), iy(x + w, y + d, z + 0.9));
      for (let k = 0; k <= 6; k++) { const px = x + k * w / 6; ctx.moveTo(ix(px, y + d), iy(px, y + d, z)); ctx.lineTo(ix(px, y + d), iy(px, y + d, z + 0.9)); }
      ctx.stroke();
    } else if (p.type === 'person') {
      shadow(ctx, p.x, p.y, 0.3, 0.2);
      person(ctx, p.x, p.y, 0, p.color || '#f0c648', t);
    } else if (p.type === 'gantry') {
      const a = p.a, b = p.b, h = 1.9;
      ctx.strokeStyle = '#5b6470'; ctx.lineWidth = 0.14; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix(a[0], a[1]), iy(a[0], a[1], 0)); ctx.lineTo(ix(a[0], a[1]), iy(a[0], a[1], h));
      ctx.moveTo(ix(b[0], b[1]), iy(b[0], b[1], 0)); ctx.lineTo(ix(b[0], b[1]), iy(b[0], b[1], h));
      ctx.stroke();
      poly(ctx, [[a[0], a[1], h - 0.45], [b[0], b[1], h - 0.45], [b[0], b[1], h + 0.1], [a[0], a[1], h + 0.1]], '#2f3640');
      const n = 8;
      for (let k = 0; k < n; k++) {
        const f0 = k / n, f1 = (k + 1) / n;
        const zz = k % 2 ? [h - 0.4, h - 0.175] : [h - 0.175, h + 0.05];
        poly(ctx, [
          [lerp(a[0], b[0], f0), lerp(a[1], b[1], f0), zz[0]], [lerp(a[0], b[0], f1), lerp(a[1], b[1], f1), zz[0]],
          [lerp(a[0], b[0], f1), lerp(a[1], b[1], f1), zz[1]], [lerp(a[0], b[0], f0), lerp(a[1], b[1], f0), zz[1]]
        ], '#f7f3ea');
      }
    }
  }

  /* ---------- Bilen (staplade skikt) ---------- */
  const VS = 1.9; // bilen ritas lite större än skala för läsbarhet
  const BODY = [[0.19, 0.03], [0.12, 0.065], [0.02, 0.085], [-0.13, 0.085], [-0.17, 0.05], [-0.17, -0.05], [-0.13, -0.085], [0.02, -0.085], [0.12, -0.065], [0.19, -0.03]];
  const CAB = [[0.1, 0.035], [0.04, 0.055], [-0.1, 0.05], [-0.13, 0.03], [-0.13, -0.03], [-0.1, -0.05], [0.04, -0.055], [0.1, -0.035]];
  const ROOF = [[0.02, 0.04], [-0.09, 0.038], [-0.09, -0.038], [0.02, -0.04]];
  const GLASS = [[0.095, 0.028], [0.03, 0.045], [0.03, -0.045], [0.095, -0.028]];
  const WING = [[-0.135, 0.1], [-0.2, 0.1], [-0.2, -0.1], [-0.135, -0.1]];
  const LIVERY = {
    xb2: { body: '#f6f2ea', bodyShade: '#d6d0c2', cab: '#ff7a2f', roof: '#ff8e4a', glass: '#22303f', wing: '#ff7a2f', wingShade: '#2a2a2e', rim: '#ffd23f' }
  };

  function drawCar(ctx, c, opts) {
    opts = opts || {};
    const L = LIVERY.xb2;
    const cs = Math.cos(c.heading), sn = Math.sin(c.heading);
    const pitch = c.pitch || 0, roll = c.roll || 0;
    const P = (lx, ly, lz) => {
      lx *= VS; ly *= VS; lz *= VS;
      const wx = c.x + lx * cs - ly * sn, wy = c.y + lx * sn + ly * cs, wz = c.z + lz + pitch * lx + roll * ly;
      return [ix(wx, wy), iy(wx, wy, wz)];
    };
    const layer = (shape, z, style, sx, sy) => {
      ctx.fillStyle = style; ctx.beginPath();
      for (let i = 0; i < shape.length; i++) {
        const q = P(shape[i][0] * (sx || 1), shape[i][1] * (sy || sx || 1), z);
        if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
      }
      ctx.fill();
    };
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;

    // Skugga på marken
    if (!opts.noShadow) {
      const g = c.ground || 0, lift = Math.max(0, c.z - g);
      const sc = 1 + lift * 0.5;
      ctx.fillStyle = 'rgba(40,30,15,' + clamp(0.3 - lift * 0.12, 0.1, 0.3) * (opts.alpha == null ? 1 : opts.alpha) + ')';
      ctx.beginPath();
      for (let i = 0; i < BODY.length; i++) {
        const lx = BODY[i][0] * VS * 1.12 * sc, ly = BODY[i][1] * VS * 1.45 * sc;
        const wx = c.x + lx * cs - ly * sn + 0.05 + lift * 0.35, wy = c.y + lx * sn + ly * cs + 0.09 + lift * 0.2;
        if (i === 0) ctx.moveTo(ix(wx, wy), iy(wx, wy, g)); else ctx.lineTo(ix(wx, wy), iy(wx, wy, g));
      }
      ctx.fill();
    }

    // Hjul
    const R = 0.043, steerA = (c.steer || 0) * 0.44;
    const wheels = [[0.14, 0.105, steerA, 0.036], [0.14, -0.105, steerA, 0.036], [-0.14, 0.108, 0, 0.046], [-0.14, -0.108, 0, 0.046]];
    // rita de bortre hjulen först
    wheels.sort((a, b) => {
      const da = (a[0] * cs - a[1] * sn) + (a[0] * sn + a[1] * cs), db = (b[0] * cs - b[1] * sn) + (b[0] * sn + b[1] * cs);
      return da - db;
    });
    // Länkarmar
    ctx.strokeStyle = '#26262a'; ctx.lineWidth = 0.035; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const w of wheels) { const a = P(w[0], w[1] * 0.3, 0.03), b = P(w[0], w[1], 0.035); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();
    for (const w of wheels) {
      const ca = Math.cos(w[2]), sa = Math.sin(w[2]), hw = w[3] / 2;
      const side = w[1] > 0 ? 1 : -1;
      for (let k = 0; k < 5; k++) {
        const z = 0.006 + k * 0.019;
        const hl = Math.sqrt(Math.max(0.0001, R * R - (z - R) * (z - R)));
        const rect = (h0, h1, l) => {
          const q = [[l, h0], [l, h1], [-l, h1], [-l, h0]];
          ctx.beginPath();
          for (let i = 0; i < 4; i++) {
            const lx = w[0] + q[i][0] * ca - q[i][1] * sa, ly = w[1] + q[i][0] * sa + q[i][1] * ca;
            const s = P(lx, ly, z);
            if (i === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]);
          }
          ctx.fill();
        };
        ctx.fillStyle = k === 4 ? '#45454b' : k >= 2 ? '#34343a' : '#232327';
        rect(-hw, hw, hl);
        if (k >= 1 && k <= 3) { ctx.fillStyle = L.rim; rect(side * hw * 0.55, side * hw, hl * 0.55); }
      }
    }
    // Chassi och kaross
    layer(BODY, 0.022, '#1f1f23', 0.95, 0.6);
    layer(BODY, 0.04, L.bodyShade);
    layer(BODY, 0.052, L.bodyShade);
    layer(BODY, 0.064, L.body);
    layer(BODY, 0.074, L.body, 0.94, 0.9);
    layer(CAB, 0.084, L.cab);
    layer(CAB, 0.094, L.cab, 0.96);
    layer(GLASS, 0.1, L.glass);
    layer(ROOF, 0.106, L.roof);
    // Vinge
    layer(WING, 0.108, L.wingShade);
    layer(WING, 0.12, L.wing);
    layer(WING, 0.128, L.wing, 1, 1);
    ctx.fillStyle = L.wingShade;
    for (const s of [1, -1]) {
      ctx.beginPath();
      const a = P(-0.135, 0.1 * s, 0.1), b = P(-0.2, 0.1 * s, 0.1), d = P(-0.2, 0.1 * s, 0.145), e = P(-0.135, 0.1 * s, 0.135);
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(d[0], d[1]); ctx.lineTo(e[0], e[1]); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- Effekter ---------- */
  function FX() {
    this.parts = [];
    this.marks = [];
    this.markHead = 0;
  }
  FX.prototype.emit = function (x, y, z, vx, vy, vz, life, size, color, grow) {
    if (this.parts.length > 260) this.parts.shift();
    this.parts.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, life: life, max: life, size: size, color: color, grow: grow || 0 });
  };
  FX.prototype.mark = function (x0, y0, x1, y1, z, a) {
    const m = { x0: x0, y0: y0, x1: x1, y1: y1, z: z, a: a };
    if (this.marks.length < 700) this.marks.push(m);
    else { this.marks[this.markHead] = m; this.markHead = (this.markHead + 1) % 700; }
  };
  FX.prototype.update = function (dt) {
    const ps = this.parts;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) { ps.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.grow) { p.vx *= 1 - dt * 3; p.vy *= 1 - dt * 3; p.vz *= 1 - dt * 2; }
      else p.vz -= 9.81 * dt;
      if (p.z < 0) { p.z = 0; p.vz = 0; p.vx *= 0.5; p.vy *= 0.5; }
    }
  };
  FX.prototype.clear = function () { this.parts.length = 0; this.marks.length = 0; this.markHead = 0; };

  /* ---------- Renderare ---------- */
  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.cam = { x: 0, y: 0, s: 40 };
    this.geo = null; this.track = null;
    this.shake = 0;
    this.resize();
  }
  Renderer.prototype.resize = function () {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
  };
  Renderer.prototype.setTrack = function (T) {
    this.track = T; this.geo = buildPaths(T);
    const s0 = T.pts[0], o = T.halfWidth + 0.35;
    this.statics = T.props.concat([
      { type: 'gantry', x: s0.x, y: s0.y, a: [s0.x + s0.nx * o, s0.y + s0.ny * o], b: [s0.x - s0.nx * o, s0.y - s0.ny * o] }
    ]);
    // funktionärer i kurvorna
    const col = ['#f0c648', '#f08a3c'];
    let k = 0;
    for (let i = 20; i < T.N; i += Math.floor(T.N / 7)) {
      const p = T.pts[i], side = p.k > 0 ? -1 : 1, d = T.halfWidth + 1.1;
      const x = p.x + p.nx * d * side, y = p.y + p.ny * d * side;
      const near = RC.Track.locate(T, x, y, -1);
      if (Math.abs(near.d) > T.halfWidth + 0.8) this.statics.push({ type: 'person', x: x, y: y, color: col[k++ % 2] });
    }
    for (const p of this.statics) p.depth = p.type === 'house' ? p.x + p.y + 7 : p.type === 'tent' ? p.x + p.y + 4 : p.type === 'stand' ? p.x + p.y + 1.2 : p.x + p.y;
  };
  Renderer.prototype.follow = function (car, dt, snap) {
    const tx = car.x + car.vx * 0.38, ty = car.y + car.vy * 0.38;
    const base = clamp(Math.min(this.w, this.h) / 10.5, 36, 72);
    const ts = base * (1 - 0.2 * clamp(car.speed / 12, 0, 1));
    if (snap) { this.cam.x = tx; this.cam.y = ty; this.cam.s = ts; return; }
    const k = Math.min(1, dt * 4.5);
    this.cam.x += (tx - this.cam.x) * k; this.cam.y += (ty - this.cam.y) * k;
    this.cam.s += (ts - this.cam.s) * Math.min(1, dt * 1.6);
  };

  Renderer.prototype.draw = function (st) {
    const ctx = this.ctx, w = this.w, h = this.h, dpr = this.dpr, T = this.track, G = this.geo;
    const W = st.weather, wet = W.wet, time = st.time;
    const S = this.cam.s;
    const shx = this.shake > 0 ? (Math.random() - 0.5) * this.shake * 10 : 0, shy = this.shake > 0 ? (Math.random() - 0.5) * this.shake * 10 : 0;
    const ox = w / 2 - ix(this.cam.x, this.cam.y) * S + shx, oy = h * 0.52 - iy(this.cam.x, this.cam.y, 0) * S + shy;
    // synligt område i iso-meter
    const vx0 = -ox / S - 3, vx1 = (w - ox) / S + 3, vy0 = -oy / S - 3, vy1 = (h - oy) / S + 6;
    const vis = (x, y, m) => { const X = ix(x, y), Y = iy(x, y, 0); return X > vx0 - (m || 0) && X < vx1 + (m || 0) && Y > vy0 - (m || 0) && Y < vy1 + (m || 0); };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = COL.grass;
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * ox, dpr * oy);
    ctx.lineJoin = 'round';

    // Klippta gräsränder
    ctx.fillStyle = COL.grassStripe;
    ctx.beginPath();
    const cxw = this.cam.x, cyw = this.cam.y, span = (w + h) / S + 20;
    for (let bx = Math.floor((cxw - span) / 5) * 5; bx < cxw + span; bx += 5) {
      const y0 = cyw - span, y1 = cyw + span;
      ctx.moveTo(ix(bx, y0), iy(bx, y0)); ctx.lineTo(ix(bx + 2.5, y0), iy(bx + 2.5, y0));
      ctx.lineTo(ix(bx + 2.5, y1), iy(bx + 2.5, y1)); ctx.lineTo(ix(bx, y1), iy(bx, y1));
    }
    ctx.fill();

    // Grästuvor och blommor
    const kinds = { dark: [COL.tuftDark, 0.05], light: [COL.tuftLight, 0.05] };
    for (const kind in kinds) {
      ctx.strokeStyle = kinds[kind][0]; ctx.lineWidth = kinds[kind][1]; ctx.lineCap = 'round';
      ctx.beginPath();
      for (const t of T.tufts) {
        if (t.kind !== kind || !vis(t.x, t.y)) continue;
        const X = ix(t.x, t.y), Y = iy(t.x, t.y), s = t.size * 0.16;
        ctx.moveTo(X - s, Y); ctx.lineTo(X - s * 1.5, Y - s * 1.4);
        ctx.moveTo(X, Y); ctx.lineTo(X, Y - s * 1.9);
        ctx.moveTo(X + s, Y); ctx.lineTo(X + s * 1.5, Y - s * 1.4);
      }
      ctx.stroke();
    }
    for (const fl of [['flowerW', '#fffdf2'], ['flowerY', '#ffd84d']]) {
      ctx.fillStyle = fl[1]; ctx.beginPath();
      for (const t of T.tufts) {
        if (t.kind !== fl[0] || !vis(t.x, t.y)) continue;
        const X = ix(t.x, t.y), Y = iy(t.x, t.y);
        ctx.moveTo(X + 0.07, Y); ctx.arc(X, Y, 0.07, 0, 6.3);
        ctx.moveTo(X + 0.33, Y + 0.1); ctx.arc(X + 0.26, Y + 0.1, 0.055, 0, 6.3);
      }
      ctx.fill();
    }

    // Banan
    const clay = mix(COL.clayDry, COL.clayWet, wet), edge = mix(COL.edgeDry, COL.edgeWet, wet), wall = mix(COL.wallDry, COL.wallWet, wet);
    ctx.strokeStyle = edge; ctx.lineWidth = 0.5; ctx.stroke(G.flat);
    ctx.fillStyle = wall; ctx.fill(G.walls);
    ctx.fillStyle = clay; ctx.fill(G.top, 'evenodd');
    ctx.save(); ctx.clip(G.top, 'evenodd');
    ctx.strokeStyle = 'rgba(70,50,60,' + (0.1 + wet * 0.05) + ')'; ctx.lineWidth = 1.5; ctx.stroke(G.center);     // inkört spår
    ctx.strokeStyle = 'rgba(255,240,210,0.13)'; ctx.lineWidth = 0.5; ctx.stroke(G.left); ctx.stroke(G.right);     // löst damm vid kanterna
    ctx.fillStyle = 'rgba(90,60,35,0.22)'; ctx.fill(G.specD);
    ctx.fillStyle = 'rgba(255,240,215,0.25)'; ctx.fill(G.specL);
    for (const sh of G.shade) { ctx.fillStyle = sh.style; ctx.fill(sh.path); }
    ctx.fillStyle = '#f7f3ea'; ctx.fill(G.checkA);
    ctx.fillStyle = '#2f3640'; ctx.fill(G.checkB);
    // Vattenpölar
    const pa = clamp((wet - 0.3) / 0.45, 0, 1);
    if (pa > 0.01) {
      for (const p of T.puddles) {
        if (!vis(p.x, p.y, 2)) continue;
        const X = ix(p.x, p.y), Y = iy(p.x, p.y), r = p.r * (0.5 + pa * 0.7);
        ctx.fillStyle = 'rgba(150,175,195,' + pa * 0.55 + ')';
        ctx.beginPath(); ctx.ellipse(X, Y, r * 1.5, r * 0.62, p.rot * 0.2, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(235,245,250,' + pa * 0.45 + ')';
        ctx.beginPath(); ctx.ellipse(X - r * 0.3, Y - r * 0.12, r * 0.55, r * 0.14, p.rot * 0.2, 0, 6.3); ctx.fill();
      }
    }
    // Däckspår
    const marks = st.fx.marks;
    if (marks.length) {
      ctx.strokeStyle = 'rgba(60,38,22,0.2)'; ctx.lineWidth = 0.07; ctx.lineCap = 'round';
      ctx.beginPath();
      for (const m of marks) { ctx.moveTo(ix(m.x0, m.y0), iy(m.x0, m.y0, m.z)); ctx.lineTo(ix(m.x1, m.y1), iy(m.x1, m.y1, m.z)); }
      ctx.stroke();
    }
    ctx.restore();

    // Rör
    ctx.lineCap = 'butt';
    ctx.strokeStyle = COL.pipeShade; ctx.lineWidth = 0.2;
    ctx.save(); ctx.translate(0.04, 0.07); ctx.stroke(G.left); ctx.stroke(G.right); ctx.restore();
    ctx.strokeStyle = COL.pipe; ctx.lineWidth = 0.15; ctx.stroke(G.pipeL); ctx.stroke(G.pipeR);
    ctx.strokeStyle = COL.pipeRed; ctx.setLineDash([0.9, 2.7]); ctx.stroke(G.pipeL); ctx.stroke(G.pipeR); ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.04;
    ctx.save(); ctx.translate(0, -0.035); ctx.stroke(G.pipeL); ctx.stroke(G.pipeR); ctx.restore();

    // Regnringar på marken
    if (W.rain > 0.05) {
      ctx.strokeStyle = 'rgba(235,245,255,0.5)'; ctx.lineWidth = 0.03;
      ctx.beginPath();
      const n = Math.floor(W.rain * 40);
      for (let i = 0; i < n; i++) {
        const ph = (time * 2.2 + i * 0.37) % 1, cyc = Math.floor(time * 2.2 + i * 0.37);
        const hx = Math.sin(i * 12.9898 + cyc * 78.233) * 43758.5453, hy = Math.sin(i * 39.346 + cyc * 11.135) * 24634.6345;
        const X = lerp(vx0, vx1, hx - Math.floor(hx)), Y = lerp(vy0, vy1, hy - Math.floor(hy)), r = 0.05 + ph * 0.22;
        ctx.moveTo(X + r, Y); ctx.ellipse(X, Y, r, r * 0.5, 0, 0, 6.3);
      }
      ctx.stroke();
    }

    // Djupsorterade objekt
    const env = { time: time, rain: W.rain, cloud: W.cloud };
    const items = [];
    for (const p of this.statics) if (vis(p.x, p.y, 9)) items.push(p);
    if (st.ghost) items.push({ type: 'ghost', depth: st.ghost.x + st.ghost.y, pose: st.ghost });
    items.push({ type: 'car', depth: st.car.x + st.car.y + 0.01 });
    items.sort((a, b) => a.depth - b.depth);
    for (const it of items) {
      if (it.type === 'car') drawCar(ctx, st.car);
      else if (it.type === 'ghost') drawCar(ctx, it.pose, { alpha: 0.38 });
      else drawProp(ctx, it, env);
    }

    // Partiklar
    for (const p of st.fx.parts) {
      const f = p.life / p.max;
      ctx.globalAlpha = p.grow ? f * 0.5 : Math.min(1, f * 2);
      ctx.fillStyle = p.color;
      const r = p.size * (p.grow ? 1 + (1 - f) * p.grow : 1);
      ctx.beginPath(); ctx.arc(ix(p.x, p.y), iy(p.x, p.y, p.z), r, 0, 6.3); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Molnskuggor
    const ca = Math.sin(clamp(W.cloud, 0, 1) * Math.PI) * 0.16;
    if (ca > 0.01) {
      for (let i = 0; i < 5; i++) {
        const R = 9 + i * 2.2;
        const px = ((i * 37.7 + time * 1.1) % 90) - 20 + T.bounds.minX - 10, py = ((i * 23.3 + time * 0.5) % 70) - 20 + T.bounds.minY;
        const X = ix(px, py), Y = iy(px, py);
        if (X < vx0 - R * 2 || X > vx1 + R * 2 || Y < vy0 - R || Y > vy1 + R) continue;
        ctx.save(); ctx.translate(X, Y); ctx.scale(1.6, 0.8);
        const gr = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R);
        gr.addColorStop(0, 'rgba(30,45,60,' + ca + ')'); gr.addColorStop(1, 'rgba(30,45,60,0)');
        ctx.fillStyle = gr; ctx.fillRect(-R, -R, 2 * R, 2 * R);
        ctx.restore();
      }
    }

    // --- Skärmrymd: ljus, regn, vinjett ---
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = clamp(W.cloud * 0.75 + W.rain * 0.35, 0, 1);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = mix([255, 246, 228], [170, 184, 204], dark);
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'screen';
    const sun = clamp(1 - W.cloud * 1.3, 0, 1);
    if (sun > 0.02) {
      const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.9);
      gr.addColorStop(0, 'rgba(255,214,140,' + sun * 0.3 + ')'); gr.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (W.rain > 0.03) {
      ctx.strokeStyle = 'rgba(225,238,255,' + (0.25 + W.rain * 0.25) + ')'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      const n = Math.floor(W.rain * 110 * Math.max(1, w * h / 500000));
      for (let i = 0; i < n; i++) {
        const sp = 900 + (i % 7) * 60;
        const x = ((i * 137.5 + time * sp * 0.22) % (w + 80)) - 40, y = ((i * 71.3 + time * sp) % (h + 60)) - 30;
        ctx.moveTo(x, y); ctx.lineTo(x + 4, y + 17);
      }
      ctx.stroke();
    }
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(25,35,25,0)'); vg.addColorStop(1, 'rgba(25,35,25,0.32)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);

    // Minikarta
    if (st.showMap) {
      const b = T.bounds, mw = Math.min(150, w * 0.26), sc = mw / (b.maxX - b.minX + 6), mh = (b.maxY - b.minY + 6) * sc;
      const mx = w - mw - 12 - (st.safeRight || 0), my = h - mh - 12 - (st.mapLift || 0);
      ctx.fillStyle = 'rgba(28,36,30,0.5)';
      ctx.beginPath(); ctx.roundRect(mx - 4, my - 4, mw + 8, mh + 8, 10); ctx.fill();
      ctx.save(); ctx.translate(mx - (b.minX - 3) * sc, my - (b.minY - 3) * sc); ctx.scale(sc, sc);
      ctx.strokeStyle = 'rgba(255,244,225,0.85)'; ctx.lineWidth = 2.2 / sc * 1.2; ctx.lineJoin = 'round'; ctx.stroke(G.mini);
      if (st.ghost) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(st.ghost.x, st.ghost.y, 2.6 / sc, 0, 6.3); ctx.fill(); }
      ctx.fillStyle = '#ff7a2f'; ctx.beginPath(); ctx.arc(st.car.x, st.car.y, 3.6 / sc, 0, 6.3); ctx.fill();
      ctx.restore();
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - 0.06);
  };

  /* Bil på mekbordet i garaget */
  function drawGarageCar(canvas, angle, steer) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const S = Math.min(w / 1.25, h / 0.8);
    ctx.setTransform(dpr * S, 0, 0, dpr * S, dpr * w / 2, dpr * h * 0.66);
    // mekmatta
    ctx.fillStyle = '#3d6f8f';
    ctx.beginPath(); ctx.ellipse(0, 0.03, 0.56, 0.24, 0, 0, 6.3); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 0.006;
    ctx.beginPath(); ctx.ellipse(0, 0.03, 0.47, 0.2, 0, 0, 6.3); ctx.stroke();
    drawCar(ctx, { x: 0, y: 0, z: 0, ground: 0, heading: angle, steer: steer || 0, pitch: 0, roll: 0 });
  }

  RC.Render = { Renderer: Renderer, FX: FX, drawCar: drawCar, drawGarageCar: drawGarageCar };
})(globalThis.RC = globalThis.RC || {});

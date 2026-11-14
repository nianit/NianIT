/* Styrning: tangentbord, touch (två spakar som på en sändare) och gamepad. */
(function (RC) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function Input(surface, sticks) {
    this.keys = {};
    this.kSteer = 0; this.kThr = 0; this.kBrk = 0;
    this.touch = { thr: null, steer: null }; // {id, ox, oy, x, y}
    this.sticks = sticks;
    this.out = { steer: 0, throttle: 0, brake: 0 };
    this.onAction = null;
    this.usedTouch = false;
    const self = this;

    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      self.keys[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
      if (self.onAction) {
        if (e.code === 'KeyR') self.onAction('reset');
        if (e.code === 'KeyG' || e.code === 'Escape') self.onAction('garage');
        if (e.code === 'Enter' || e.code === 'Space') self.onAction('start');
      }
    });
    window.addEventListener('keyup', function (e) { self.keys[e.code] = false; });
    window.addEventListener('blur', function () { self.keys = {}; });

    const R = 62;
    function show(kind, t) {
      const el = self.sticks[kind];
      if (!el) return;
      if (!t) { el.classList.remove('on'); return; }
      el.classList.add('on');
      el.style.left = t.ox + 'px'; el.style.top = t.oy + 'px';
      const dx = kind === 'steer' ? clamp(t.x - t.ox, -R, R) : 0, dy = kind === 'thr' ? clamp(t.y - t.oy, -R, R) : 0;
      el.firstElementChild.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    }
    surface.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      self.usedTouch = true;
      const kind = e.clientX < window.innerWidth / 2 ? 'thr' : 'steer';
      if (self.touch[kind]) return;
      self.touch[kind] = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
      show(kind, self.touch[kind]);
      try { surface.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
      e.preventDefault();
    });
    surface.addEventListener('pointermove', function (e) {
      for (const kind of ['thr', 'steer']) {
        const t = self.touch[kind];
        if (t && t.id === e.pointerId) { t.x = e.clientX; t.y = e.clientY; show(kind, t); }
      }
    });
    const end = function (e) {
      for (const kind of ['thr', 'steer']) {
        const t = self.touch[kind];
        if (t && t.id === e.pointerId) { self.touch[kind] = null; show(kind, null); }
      }
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    this.R = R;
  }

  Input.prototype.poll = function (dt) {
    const k = this.keys, o = this.out;
    // Tangentbord: mjuka ramper så digitala knappar blir körbara
    const ks = (k.ArrowRight || k.KeyD ? 1 : 0) - (k.ArrowLeft || k.KeyA ? 1 : 0);
    const kt = k.ArrowUp || k.KeyW ? 1 : 0, kb = k.ArrowDown || k.KeyS || k.Space ? 1 : 0;
    const ramp = (cur, target, up, down) => cur + clamp(target - cur, -down * dt, up * dt);
    this.kSteer = ramp(this.kSteer, ks, ks === 0 || ks * this.kSteer < 0 ? 7 : 3.6, ks === 0 || ks * this.kSteer < 0 ? 7 : 3.6);
    this.kThr = ramp(this.kThr, kt, 3.2, 8);
    this.kBrk = ramp(this.kBrk, kb, 5, 10);
    let steer = this.kSteer, thr = this.kThr, brk = this.kBrk;

    // Touch
    const T = this.touch, R = this.R;
    if (T.steer) {
      const v = clamp((T.steer.x - T.steer.ox) / R, -1, 1);
      steer = Math.sign(v) * Math.pow(Math.abs(v), 1.35); // lite expo kring mitten
    }
    if (T.thr) {
      const v = clamp((T.thr.oy - T.thr.y) / R, -1, 1);
      if (v >= 0) { thr = v; brk = 0; } else { brk = -v; thr = 0; }
    }

    // Gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const dz = v => Math.abs(v) < 0.08 ? 0 : v;
      const gs = dz(p.axes[0] || 0);
      const rt = p.buttons[7] ? p.buttons[7].value : 0, lt = p.buttons[6] ? p.buttons[6].value : 0;
      const ry = dz(p.axes[3] || 0);
      const gt = Math.max(rt, ry < 0 ? -ry : 0), gb = Math.max(lt, ry > 0 ? ry : 0);
      if (Math.abs(gs) > Math.abs(steer)) steer = gs;
      if (gt > thr) thr = gt;
      if (gb > brk) brk = gb;
      if (this.onAction) {
        const b = i => p.buttons[i] && p.buttons[i].pressed;
        const now = (b(0) ? 1 : 0) | (b(3) ? 2 : 0) | (b(9) ? 4 : 0);
        const edge = now & ~(this.padPrev || 0);
        if (edge & 1) this.onAction('start');
        if (edge & 2) this.onAction('reset');
        if (edge & 4) this.onAction('garage');
        this.padPrev = now;
      }
      break;
    }
    o.steer = clamp(steer, -1, 1); o.throttle = clamp(thr, 0, 1); o.brake = clamp(brk, 0, 1);
    return o;
  };

  RC.Input = Input;
})(globalThis.RC = globalThis.RC || {});

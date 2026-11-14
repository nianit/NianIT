/* Spelloop, varvtider, spökbil, garage och HUD. */
(function (RC) {
  'use strict';
  const $ = id => document.getElementById(id);
  const DT = 1 / 240, GHOST_EVERY = 8, GHOST_HZ = 30, GHOST_STRIDE = 6;
  const STORE = 'rcbanan.v1';
  const params = new URLSearchParams(location.search);

  // ---------- Sparat ----------
  let save = { setup: RC.Car.defaultSetup(), best: {}, muted: false };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (raw) { save = Object.assign(save, raw); save.setup = Object.assign(RC.Car.defaultSetup(), raw.setup || {}); }
  } catch (e) { /* börja om */ }
  function persist() { try { localStorage.setItem(STORE, JSON.stringify(save)); } catch (e) { /* fullt eller privat läge */ } }

  // ---------- Värld ----------
  const T = RC.Track.build(RC.Track.TRACKS.jonsered);
  const car = RC.Car.create(RC.Car.CARS.xb2);
  const weather = new RC.Weather(T.climate);
  const fx = new RC.Render.FX();
  const renderer = new RC.Render.Renderer($('view'));
  renderer.setTrack(T);
  const input = new RC.Input($('view'), { thr: $('stickThr'), steer: $('stickSteer') });
  const audio = new RC.Audio();
  audio.muted = !!save.muted;

  if (params.get('weather') && RC.WeatherKinds[params.get('weather')]) {
    weather.kind = params.get('weather'); weather.timeLeft = 9999;
    weather.cloud = RC.WeatherKinds[weather.kind].cloud; weather.rain = RC.WeatherKinds[weather.kind].rain;
    if (weather.rain > 0) weather.wet = 0.9;
  }

  let mode = 'menu';            // menu | drive | garage
  let garageFrom = 'menu';
  let time = 0, acc = 0, last = 0;
  let P = RC.Car.derive(save.setup, 0);
  const auto = params.get('auto') === '1';

  const lap = { running: false, t: 0, sector: 0, valid: true, last: null, splits: [], rec: [], tick: 0 };
  let best = save.best[T.id] || null;   // {time, splits, ghost}
  let ghostPose = null;
  let stuck = 0;

  function spawn() {
    RC.Car.place(car, T, 0, 4);
    car.cut = false;
    lap.running = false; lap.t = 0; lap.sector = 0; lap.valid = true; lap.rec = []; lap.splits = [];
    ghostPose = null;
    renderer.follow(car, 0, true);
  }
  spawn();

  // ---------- HUD ----------
  const fmt = t => {
    if (t == null) return '–';
    const m = Math.floor(t / 60), s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
  };
  let toastTimer = 0;
  function toast(msg, gold) {
    const el = $('toast');
    el.textContent = msg; el.className = 'show' + (gold ? ' gold' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ''; }, 1700);
  }
  let deltaTimer = 0;
  function showDelta(d) {
    const el = $('delta');
    el.textContent = (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2);
    el.className = 'delta ' + (d > 0 ? 'up' : 'down');
    el.style.opacity = 1;
    clearTimeout(deltaTimer);
    deltaTimer = setTimeout(() => { el.style.opacity = 0; }, 2600);
  }
  function hud() {
    $('lapTime').textContent = fmt(lap.running ? lap.t : 0);
    $('lapTime').classList.toggle('invalid', lap.running && !lap.valid);
    $('bestTime').textContent = fmt(best && best.time);
    $('lastTime').textContent = fmt(lap.last);
    const wi = weather.info(), wn = weather.nextInfo();
    $('wIcon').textContent = wi.icon; $('wLabel').textContent = wi.label;
    $('grip').textContent = Math.round(P.mu / 1.06 * 100) + ' %';
    const tl = Math.max(0, weather.timeLeft);
    $('wNext').textContent = tl > 600 ? '–' : wn.icon + ' ' + Math.floor(tl / 60) + ':' + String(Math.floor(tl % 60)).padStart(2, '0');
    $('speed').textContent = Math.round(car.speed * 3.6);
  }

  // ---------- Varv ----------
  function recordFrame() {
    lap.rec.push(+car.x.toFixed(3), +car.y.toFixed(3), +car.z.toFixed(3), +car.heading.toFixed(3), +car.pitch.toFixed(2), +car.steer.toFixed(2));
  }
  function ghostAt(t) {
    if (!best || !best.ghost) return null;
    const g = best.ghost, n = g.length / GHOST_STRIDE, f = t * GHOST_HZ;
    const i = Math.floor(f);
    if (i >= n - 1) return null;
    const a = i * GHOST_STRIDE, b = a + GHOST_STRIDE, u = f - i;
    let dh = g[b + 3] - g[a + 3];
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return {
      x: g[a] + (g[b] - g[a]) * u, y: g[a + 1] + (g[b + 1] - g[a + 1]) * u, z: g[a + 2] + (g[b + 2] - g[a + 2]) * u,
      heading: g[a + 3] + dh * u, pitch: g[a + 4], steer: g[a + 5], roll: 0, ground: 0
    };
  }
  function lapLogic(prevIdx) {
    const N = T.N, i = car.idx;
    if (prevIdx < 0) return;
    const fwd = prevIdx > N * 0.9 && i < N * 0.1, back = prevIdx < N * 0.1 && i > N * 0.9;
    if (back) { lap.valid = false; return; }
    if (lap.running) {
      if (lap.sector === 0 && i >= N / 3 && i < N / 2) sectorDone(0);
      else if (lap.sector === 1 && i >= 2 * N / 3 && i < N * 0.9) sectorDone(1);
      if (car.cut) lap.valid = false;
    }
    if (!fwd) return;
    if (lap.running) {
      const ok = lap.valid && lap.sector === 2 && !car.cut;
      if (ok) {
        lap.last = lap.t;
        if (best) showDelta(lap.t - best.time);
        if (!best || lap.t < best.time) {
          recordFrame();
          best = { time: lap.t, splits: lap.splits.slice(), ghost: lap.rec };
          save.best[T.id] = best; persist();
          if (!auto || mode === 'drive') { toast('Nytt banrekord  ' + fmt(lap.t), true); audio.beep(1320, 0.25); }
        } else audio.beep(880, 0.12);
      } else if (mode === 'drive') toast('Ogiltigt varv');
    } else audio.beep(880, 0.12);
    lap.running = true; lap.t = 0; lap.sector = 0; lap.valid = true; lap.rec = []; lap.splits = []; lap.tick = 0;
    car.cut = false;
  }
  function sectorDone(k) {
    lap.splits[k] = lap.t; lap.sector = k + 1;
    if (lap.valid && best && best.splits && best.splits[k] != null && mode === 'drive') showDelta(lap.t - best.splits[k]);
  }

  // ---------- Effekter ----------
  function effects(dt) {
    const wet = weather.wet;
    const dust = wet > 0.5 ? 'rgb(96,70,48)' : 'rgb(226,196,150)';
    const cs = Math.cos(car.heading), sn = Math.sin(car.heading);
    const rear = [[-0.22, 0.16], [-0.22, -0.16]];
    const onGround = !car.air;
    const amount = Math.max(car.slip * 0.9, car.spin, car.onTrack ? 0 : Math.min(1, car.speed / 5) * 0.5);
    if (onGround && amount > 0.25 && car.speed > 1 && Math.random() < amount * dt * 90) {
      const w = rear[Math.random() < 0.5 ? 0 : 1];
      const x = car.x + w[0] * cs - w[1] * sn, y = car.y + w[0] * sn + w[1] * cs;
      if (wet > 0.5) fx.emit(x, y, car.z + 0.05, -car.vx * 0.25 + (Math.random() - 0.5), -car.vy * 0.25 + (Math.random() - 0.5), 1 + Math.random() * 1.5, 0.5, 0.04 + Math.random() * 0.03, dust, 0);
      else fx.emit(x, y, car.z + 0.05, car.vx * 0.15 + (Math.random() - 0.5) * 0.6, car.vy * 0.15 + (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.4, 0.7 + Math.random() * 0.4, 0.09 + Math.random() * 0.06, dust, 2.4);
    }
    // vattenstänk i regn
    if (onGround && wet > 0.35 && car.speed > 3 && Math.random() < dt * 40 * wet) {
      const w = rear[Math.random() < 0.5 ? 0 : 1];
      fx.emit(car.x + w[0] * cs - w[1] * sn, car.y + w[0] * sn + w[1] * cs, car.z + 0.04, -car.vx * 0.2 + (Math.random() - 0.5), -car.vy * 0.2 + (Math.random() - 0.5), 0.8 + Math.random(), 0.35, 0.03, 'rgb(215,230,240)', 0);
    }
    // däckspår
    if (onGround && car.onTrack && (car.slip > 0.45 || car.spin > 0.3) && car.speed > 1.5) {
      for (const w of rear) {
        const x = car.x + w[0] * cs - w[1] * sn, y = car.y + w[0] * sn + w[1] * cs;
        const key = w[1] > 0 ? 'ml' : 'mr';
        if (car[key]) fx.mark(car[key][0], car[key][1], x, y, car.z, 1);
        car[key] = [x, y];
      }
    } else { car.ml = car.mr = null; }
    for (const e of car.events) {
      if (e === 'bottom' || e === 'land') {
        const hard = e === 'bottom';
        if (mode === 'drive') { renderer.shake = hard ? 0.7 : 0.25; audio.thud(hard ? 1 : 0.3); }
        for (let i = 0; i < (hard ? 12 : 5); i++) {
          const a = Math.random() * 6.3, s = 0.6 + Math.random() * 1.2;
          fx.emit(car.x, car.y, car.z + 0.03, Math.cos(a) * s + car.vx * 0.2, Math.sin(a) * s + car.vy * 0.2, 0.3, 0.6, 0.1, dust, 2.5);
        }
      } else if (e === 'pipe') {
        if (mode === 'drive') { renderer.shake = Math.min(0.6, car.hitV * 0.2); audio.thud(Math.min(1, car.hitV / 4)); }
      } else if (e === 'crash') { if (mode === 'drive') toast('Krasch!'); }
      else if (e === 'marshal') { if (mode === 'drive') toast('Funktionären vände bilen'); }
    }
    fx.update(dt);
  }

  // ---------- Garage ----------
  function buildGarage() {
    const list = $('setupList');
    list.innerHTML = '';
    for (const def of RC.Car.SETUP) {
      const row = document.createElement('div'); row.className = 'setup-row';
      const name = document.createElement('div'); name.className = 'name'; name.textContent = def.name;
      const seg = document.createElement('div'); seg.className = 'seg';
      const hint = document.createElement('div'); hint.className = 'hint-text';
      for (const o of def.options) {
        const b = document.createElement('button');
        b.textContent = o.label;
        if (save.setup[def.id] === o.id) { b.className = 'sel'; hint.textContent = o.hint; }
        b.addEventListener('click', () => { save.setup[def.id] = o.id; persist(); buildGarage(); });
        seg.appendChild(b);
      }
      row.appendChild(name); row.appendChild(seg); row.appendChild(hint);
      list.appendChild(row);
    }
    const w = weather.wet;
    $('garageCond').textContent = weather.info().icon + ' ' + weather.info().label + ' · banan är ' + (w < 0.15 ? 'torr' : w < 0.5 ? 'fuktig' : 'blöt') +
      ' · sen ' + weather.nextInfo().label.toLowerCase();
  }
  function setMode(m) {
    if (m === 'garage') { garageFrom = mode === 'garage' ? garageFrom : mode; buildGarage(); }
    if (m === 'drive' && mode === 'menu') { spawn(); fx.clear(); }
    mode = m;
    $('menu').classList.toggle('hidden', m !== 'menu');
    $('garage').classList.toggle('hidden', m !== 'garage');
    $('hud').classList.toggle('hidden', m !== 'drive');
    if (m === 'menu') $('menuBest').textContent = best ? 'Banrekord  ' + fmt(best.time) : '';
    if (m === 'drive') { audio.start(); setTimeout(() => $('touchHint').classList.add('gone'), 6000); }
  }
  function resetCar() {
    if (mode !== 'drive') return;
    RC.Car.place(car, T, car.idx, 0);
    toast('Tillbaka på banan');
  }
  function action(a) {
    if (a === 'start' && mode === 'menu') setMode('drive');
    else if (a === 'reset') resetCar();
    else if (a === 'garage') { if (mode === 'garage') setMode(garageFrom); else setMode('garage'); }
  }
  input.onAction = action;
  $('btnStart').addEventListener('click', () => setMode('drive'));
  $('btnMenuGarage').addEventListener('click', () => setMode('garage'));
  $('btnGarage').addEventListener('click', () => setMode('garage'));
  $('btnGarageClose').addEventListener('click', () => setMode('drive'));
  $('btnDefault').addEventListener('click', () => { save.setup = RC.Car.defaultSetup(); persist(); buildGarage(); });
  $('btnReset').addEventListener('click', resetCar);
  const soundBtn = $('btnSound');
  soundBtn.textContent = save.muted ? '🔇' : '🔊';
  soundBtn.addEventListener('click', () => {
    save.muted = !save.muted; persist(); audio.setMuted(save.muted); soundBtn.textContent = save.muted ? '🔇' : '🔊';
  });
  window.addEventListener('resize', () => renderer.resize());
  document.addEventListener('visibilitychange', () => { last = 0; if (document.hidden) audio.update(0, 0, 0, 0, false); });

  // ---------- Loop ----------
  const idle = { steer: 0, throttle: 0, brake: 0 };
  function frame(now) {
    requestAnimationFrame(frame);
    const dtFrame = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    time += dtFrame;
    const simulate = mode !== 'garage';
    if (simulate) {
      weather.update(dtFrame);
      P = RC.Car.derive(save.setup, weather.wet);
      const human = input.poll(dtFrame);
      acc += dtFrame;
      while (acc >= DT) {
        acc -= DT;
        const ctl = (mode === 'menu' || auto) ? RC.Car.autopilot(car, T, P, 0.7) : human;
        const prev = car.idx;
        RC.Car.step(car, ctl, DT, T, P);
        lapLogic(prev);
        if (lap.running) {
          if (lap.tick++ % GHOST_EVERY === 0) recordFrame();
          lap.t += DT;
        }
        if (car.events.length) effectsEvents.push.apply(effectsEvents, car.events);
      }
      car.events = effectsEvents.splice(0);
      effects(dtFrame);
      car.events = [];
      // demobilen fastnar ibland – ställ tillbaka den
      if (mode === 'menu' || auto) {
        stuck = car.speed < 0.6 ? stuck + dtFrame : 0;
        if (stuck > 2) { RC.Car.place(car, T, car.idx, 0); stuck = 0; }
      }
      ghostPose = mode === 'drive' && lap.running ? ghostAt(lap.t) : null;
      renderer.follow(car, dtFrame);
      audio.update(Math.min(1, car.speed / 14), car.throttle, Math.max(car.slip, car.spin), weather.rain, mode === 'drive');
      if (mode === 'drive') hud();
    } else {
      input.poll(dtFrame);
      RC.Render.drawGarageCar($('garageCar'), time * 0.6, Math.sin(time * 1.3) * 0.6);
    }
    renderer.draw({ car: car, ghost: ghostPose, weather: weather, fx: fx, time: time, showMap: mode === 'drive', mapLift: input.usedTouch ? 0 : 0 });
  }
  const effectsEvents = [];
  setMode(params.get('start') === '1' ? 'drive' : 'menu');
  requestAnimationFrame(frame);

  // För felsökning och tester
  RC.game = { car: car, track: T, weather: weather, lap: lap, get best() { return best; }, get mode() { return mode; }, setMode: setMode, save: save };
})(globalThis.RC = globalThis.RC || {});

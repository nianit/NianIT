/* Bil: setup, fysik och autopilot. Ingen DOM här. */
(function (RC) {
  'use strict';
  const Track = RC.Track;
  const G = 9.81;

  const CARS = {
    xb2: {
      id: 'xb2', name: 'XRAY XB2', klass: '1/10 2WD buggy',
      mass: 1.6, wheelbase: 0.28, cgToFront: 0.165, cgHeight: 0.045, inertia: 0.024,
      maxSteer: 0.44
    }
  };

  /* Varje val ska märkas på banan. Första värdet i "fx" förklaras i garaget. */
  const SETUP = [
    {
      id: 'tires', name: 'Däck', def: 'minipin', options: [
        { id: 'minipin', label: 'Minipin', hint: 'Mest grepp på torr, hård bana. Hopplöst i regn.', dry: 1.06, wet: 0.56 },
        { id: 'pin', label: 'Pinnar', hint: 'Allround. Okej i allt, bäst i inget.', dry: 0.96, wet: 0.74 },
        { id: 'spike', label: 'Spik', hint: 'Gräver sig ner i blöt lera. Flyter runt på torrt.', dry: 0.84, wet: 0.88 }
      ]
    },
    {
      id: 'motor', name: 'Motor', def: 'm135', options: [
        { id: 'm175', label: '17.5T', hint: 'Stock. Snäll och lättkörd.', power: 62, vmax: 9.5, force: 8.5 },
        { id: 'm135', label: '13.5T', hint: 'Lagom med tryck.', power: 95, vmax: 11.5, force: 10.5 },
        { id: 'm85', label: '8.5T', hint: 'Modified. Hjulspinn överallt – kräver gaskänsla.', power: 150, vmax: 14, force: 13.5 }
      ]
    },
    {
      id: 'gearing', name: 'Utväxling', def: 'mid', options: [
        { id: 'short', label: 'Kort', hint: 'Rivstart ur kurvorna, lägre toppfart.', gear: 0.88 },
        { id: 'mid', label: 'Mellan', hint: 'Balanserad.', gear: 1.0 },
        { id: 'long', label: 'Lång', hint: 'Högre toppfart, segare acceleration.', gear: 1.13 }
      ]
    },
    {
      id: 'frontOil', name: 'Dämpare fram', def: 'mid', options: [
        { id: 'soft', label: 'Mjuk', hint: 'Mer styrning in i kurvan, bottnar lättare i landningar.', grip: 1.06, land: -0.25 },
        { id: 'mid', label: 'Medel', hint: 'Neutral.', grip: 1.0, land: 0 },
        { id: 'hard', label: 'Hård', hint: 'Lugnare framände, tål hårda landningar.', grip: 0.94, land: 0.25 }
      ]
    },
    {
      id: 'rearOil', name: 'Dämpare bak', def: 'mid', options: [
        { id: 'soft', label: 'Mjuk', hint: 'Mer bakgrepp och drivning, bottnar lättare.', grip: 1.06, land: -0.25 },
        { id: 'mid', label: 'Medel', hint: 'Neutral.', grip: 1.0, land: 0 },
        { id: 'hard', label: 'Hård', hint: 'Lösare bakände som roterar, tål landningar.', grip: 0.94, land: 0.25 }
      ]
    },
    {
      id: 'diff', name: 'Diffolja', def: 'mid', options: [
        { id: 'thin', label: '3k', hint: 'Roterar lätt utan gas, sämre drivning på gas.', on: 0.9, off: 0.94, push: 1.0 },
        { id: 'mid', label: '5k', hint: 'Neutral.', on: 1.0, off: 1.0, push: 1.0 },
        { id: 'thick', label: '10k', hint: 'Drar rakt på gas, understyr ut ur kurvan.', on: 1.08, off: 1.04, push: 0.95 }
      ]
    },
    {
      id: 'rideHeight', name: 'Markfrigång', def: 'mid', options: [
        { id: 'low', label: '20 mm', hint: 'Låg tyngdpunkt: mer kurvgrepp, slår i vid hopp.', grip: 1.04, land: -0.45, cg: 0.85 },
        { id: 'mid', label: '23 mm', hint: 'Neutral.', grip: 1.0, land: 0, cg: 1.0 },
        { id: 'high', label: '26 mm', hint: 'Sväljer landningar, kränger mer i kurvor.', grip: 0.96, land: 0.45, cg: 1.2 }
      ]
    }
  ];

  function defaultSetup() {
    const s = {};
    for (const d of SETUP) s[d.id] = d.def;
    return s;
  }
  function opt(setup, id) {
    const d = SETUP.find(x => x.id === id);
    return d.options.find(o => o.id === setup[id]) || d.options.find(o => o.id === d.def);
  }

  /* Setup + väta -> fysikparametrar */
  function derive(setup, wet) {
    const tire = opt(setup, 'tires'), motor = opt(setup, 'motor'), gear = opt(setup, 'gearing');
    const fo = opt(setup, 'frontOil'), ro = opt(setup, 'rearOil'), diff = opt(setup, 'diff'), rh = opt(setup, 'rideHeight');
    const mu = tire.dry + (tire.wet - tire.dry) * wet;
    return {
      mu: mu,
      muF: mu * fo.grip * rh.grip,
      muR: mu * ro.grip * rh.grip,
      power: motor.power,
      vmax: motor.vmax * gear.gear,
      force: motor.force / gear.gear,
      diffOn: diff.on, diffOff: diff.off, diffPush: diff.push,
      landThr: 2.6 + fo.land + ro.land + rh.land,
      cgMul: rh.cg
    };
  }

  function createCar(spec) {
    return {
      spec: spec, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, omega: 0,
      steer: 0, pitch: 0, roll: 0, axF: 0, ayF: 0, ground: 0, air: false, airTime: 0,
      idx: -1, d: 0, inside: true, onTrack: true, cut: false, progress: 0,
      slip: 0, spin: 0, speed: 0, vf: 0, throttle: 0, brake: 0,
      crashed: 0, wheelRot: 0, events: []
    };
  }

  function placeOnTrack(car, T, idx, back) {
    const N = T.N;
    const i = ((idx - Math.round((back || 0) / T.ds)) % N + N) % N;
    const p = T.pts[i];
    car.x = p.x; car.y = p.y; car.heading = Math.atan2(p.ty, p.tx);
    car.vx = car.vy = car.vz = car.omega = 0;
    car.z = car.ground = p.h; car.air = false; car.steer = 0; car.pitch = 0; car.roll = 0;
    car.idx = i; car.d = 0; car.inside = true; car.onTrack = true; car.crashed = 0; car.axF = 0;
  }

  function step(car, ctl, dt, T, P) {
    const S = car.spec;
    const hw = T.halfWidth;
    car.events.length = 0;

    // --- Var på banan? ---
    let loc = Track.locate(T, car.x, car.y, car.idx, 30);
    if (Math.abs(loc.d) > hw + 2.4) loc = Track.locate(T, car.x, car.y, -1);
    if (car.idx >= 0) {
      let di = loc.i - car.idx;
      if (di > T.N / 2) di -= T.N; else if (di < -T.N / 2) di += T.N;
      if (Math.abs(di) > T.N * 0.04) car.cut = true; else car.progress += di;
    }
    car.idx = loc.i; car.d = loc.d;
    const g = Track.groundHeight(T, loc);
    const prevGround = car.ground;
    car.ground = g;
    car.onTrack = Math.abs(loc.d) <= hw;

    let thr = ctl.throttle, brk = ctl.brake, steerIn = ctl.steer;
    if (car.crashed > 0) {
      car.crashed -= dt; thr = 0; brk = 0; steerIn = 0;
      if (car.crashed <= 0) { placeOnTrack(car, T, car.idx, 0); car.events.push('marshal'); return; }
    }
    car.throttle = thr; car.brake = brk;

    // Servo
    const sr = 9 * dt;
    car.steer += Math.max(-sr, Math.min(sr, steerIn - car.steer));

    const cs = Math.cos(car.heading), sn = Math.sin(car.heading);
    let vf = car.vx * cs + car.vy * sn;          // framåt
    let vl = -car.vx * sn + car.vy * cs;         // i sidled (+ = "höger" på skärmen)
    const wasAir = car.air;
    const slopeV = (g - prevGround) / dt;        // markens höjdändring under bilen

    // --- Vertikalt ---
    car.vz -= G * dt;
    car.z += car.vz * dt;
    if (car.z <= g + 0.004) {
      if (wasAir && car.airTime > 0.12) {
        const impact = slopeV - car.vz;
        const sp = Math.hypot(car.vx, car.vy);
        const slopeAng = Math.atan2(slopeV, Math.max(1, sp));
        const mism = Math.abs(car.pitch - slopeAng);
        let keep = 1;
        if (impact > P.landThr) keep -= Math.min(0.4, (impact - P.landThr) * 0.1);
        if (mism > 0.3) keep -= Math.min(0.3, (mism - 0.3) * 0.5);
        if (mism > 0.85 && sp > 2) { car.crashed = 1.5; car.events.push('crash'); keep = 0.35; }
        car.vx *= keep; car.vy *= keep;
        vf *= keep; vl *= keep;
        car.events.push(keep < 0.93 ? 'bottom' : 'land');
        car.landImpact = impact;
      }
      car.z = g; car.vz = slopeV; car.air = false; car.airTime = 0;
    } else {
      if (car.z > g + 0.03) car.air = true;
      if (car.air) car.airTime += dt;
    }

    const grounded = !car.air;
    const m = S.mass, L = S.wheelbase, a = S.cgToFront, b = L - a;
    let ax = 0, ay = 0, yawAcc = 0;
    car.spin = 0; car.slip = 0;

    if (grounded) {
      const surf = car.onTrack ? 1 : 0.6;
      const muF = P.muF * surf, muR = P.muR * surf;
      // Viktöverföring
      const h = S.cgHeight * P.cgMul;
      let Nf = m * G * (b / L) - m * car.axF * h / L * 2.2;
      Nf = Math.max(0.12 * m * G, Math.min(0.88 * m * G, Nf));
      const Nr = m * G - Nf;

      const dir = vf >= 0 ? 1 : -1;
      const vfa = Math.max(Math.abs(vf), 1.0);
      const delta = car.steer * S.maxSteer / (1 + (vf / 15) * (vf / 15));

      // Längskraft (bakhjulsdrift, broms bak)
      let Fx = 0, demand = 0;
      const lim = muR * Nr;
      if (thr > 0) {
        const v = Math.max(vf, 0.6);
        demand = thr * Math.min(P.force, P.power / v) * Math.max(0, Math.min(1, (P.vmax - vf) / (0.12 * P.vmax)));
        if (vf < -0.3) demand = thr * P.force; // gas under backning = broms
      }
      if (brk > 0) {
        if (vf > 0.35) demand -= brk * 1.25 * lim;
        else demand -= brk * 0.45 * Math.min(P.force, lim) * Math.max(0, Math.min(1, (3 + vf) / 1.5)); // backa
      }
      const limOn = lim * (demand > 0 ? P.diffOn : 1);
      Fx = Math.max(-limOn, Math.min(limOn, demand));
      const over = Math.abs(demand) / Math.max(0.01, limOn);
      car.spin = Math.max(0, Math.min(1, over - 1));
      const use = Math.min(1, over);
      const rearCap = Math.sqrt(1 - 0.62 * use * use) * (thr > 0.05 ? 1 : P.diffOff);
      const frontMul = thr > 0.3 ? P.diffPush : 1;

      // Sidkrafter
      const aF = Math.atan2(vl + a * car.omega, vfa) - delta * dir;
      const aR = Math.atan2(vl - b * car.omega, vfa);
      const C = 8.5;
      const Ff = -muF * frontMul * Nf * Math.tanh(C * aF);
      const Fr = -muR * rearCap * Nr * Math.tanh(C * aR);
      car.slip = Math.min(1, Math.max(Math.abs(aR), Math.abs(aF) * 0.7) * 2.2) * Math.min(1, Math.abs(vf) / 3);

      // Motstånd
      let drag = -(0.022 * vf * Math.abs(vf)) - (Math.abs(vf) > 0.05 ? dir * 0.45 : vf * 9);
      if (thr < 0.02 && brk < 0.02) drag -= dir * Math.min(1.6, Math.abs(vf) * 1.5); // motorbroms
      if (!car.onTrack) drag -= vf * 0.75 + dir * Math.min(1.2, Math.abs(vf) * 2);
      if (car.crashed > 0) drag -= vf * 3.5;

      ax = (Fx + drag - Ff * Math.sin(delta)) / m;
      ay = (Ff * Math.cos(delta) + Fr) / m;
      yawAcc = (a * Ff * Math.cos(delta) - b * Fr) / S.inertia;

      vf += ax * dt; vl += ay * dt;
      car.omega += yawAcc * dt;
      car.vx = vf * cs - vl * sn;
      car.vy = vf * sn + vl * cs;
      car.axF += (ax - car.axF) * Math.min(1, dt * 12);
      car.ayF += (ay - car.ayF) * Math.min(1, dt * 10);

      const pitchT = -Math.atan2(slopeV, Math.max(1.5, Math.abs(vf))) * dir - car.axF * 0.012;
      car.pitch += (-pitchT - car.pitch) * Math.min(1, dt * 22);
      car.roll += (car.ayF * 0.012 - car.roll) * Math.min(1, dt * 14);
    } else {
      // I luften: gas lyfter nosen, broms sänker den
      const sp = Math.hypot(car.vx, car.vy);
      const target = Math.atan2(car.vz, Math.max(1, sp)) + (thr - brk) * 0.55;
      car.pitch += (target - car.pitch) * Math.min(1, dt * 3.2);
      car.omega *= 1 - dt * 0.6;
      car.roll *= 1 - dt * 3;
      car.axF *= 1 - dt * 6;
    }
    if (car.crashed > 0) car.omega += (7 - car.omega) * dt * 3;

    car.heading += car.omega * dt;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    // --- Rör (banavgränsning) ---
    const d2 = (car.x - loc.p.x) * loc.p.nx + (car.y - loc.p.y) * loc.p.ny;
    const edge = hw - 0.14, ad = Math.abs(d2);
    if (car.inside) {
      if (ad > edge) {
        if (car.z - g < 0.09) {
          const sgn = d2 > 0 ? 1 : -1;
          const nx = loc.p.nx * sgn, ny = loc.p.ny * sgn;
          const vn = car.vx * nx + car.vy * ny;
          if (vn > 0) {
            car.vx -= 1.3 * vn * nx; car.vy -= 1.3 * vn * ny;
            const scrub = 1 - 0.3 * Math.min(1, vn / 3);
            car.vx *= scrub; car.vy *= scrub;
            // vrid nosen längs röret
            const tdir = (car.vx * loc.p.tx + car.vy * loc.p.ty) >= 0 ? 1 : -1;
            const want = Math.atan2(loc.p.ty * tdir, loc.p.tx * tdir);
            let dh = want - car.heading;
            dh = Math.atan2(Math.sin(dh), Math.cos(dh));
            car.omega += dh * Math.min(1, vn / 2) * 6;
            if (vn > 0.8) { car.events.push('pipe'); car.hitV = vn; }
          }
          car.x -= nx * (ad - edge); car.y -= ny * (ad - edge);
        } else if (ad > hw + 0.35) {
          car.inside = false;
        }
      }
    } else if (ad < edge - 0.1) {
      car.inside = true;
    }

    car.speed = Math.hypot(car.vx, car.vy);
    car.vf = vf;
    car.wheelRot += vf * dt / 0.043 * (1 + car.spin * 2);
  }

  /* Autopilot: används för demoläge och för fysiktester */
  function autopilot(car, T, P, skill) {
    const N = T.N, k = skill == null ? 0.82 : skill;
    const v = Math.max(0, car.vf);
    const la = Math.round((1.3 + 0.3 * v) / T.ds);
    const tp = T.pts[(car.idx + la) % N];
    let dh = Math.atan2(tp.y - car.y, tp.x - car.x) - car.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    // Lägsta tillåtna fart framåt, med bromssträcka
    let vt = P.vmax;
    const decel = P.mu * G * 0.55;
    const ahead = Math.round((4 + v * v / (2 * decel)) / T.ds);
    for (let j = 0; j < ahead; j += 2) {
      const p = T.pts[(car.idx + j) % N];
      const kk = Math.abs(p.k);
      const vc = kk < 0.02 ? 99 : Math.sqrt(P.mu * G * k / kk);
      const dist = j * T.ds;
      vt = Math.min(vt, Math.sqrt(vc * vc + 2 * decel * dist));
    }
    const out = { steer: Math.max(-1, Math.min(1, dh * 2.4)), throttle: 0, brake: 0 };
    if (car.air) { out.throttle = 0.15; return out; }
    if (v < vt) out.throttle = Math.min(1, (vt - v) * 0.9 + 0.15);
    else if (v > vt + 0.4) out.brake = Math.min(1, (v - vt) * 0.5);
    return out;
  }

  RC.Car = {
    CARS: CARS, SETUP: SETUP, defaultSetup: defaultSetup, derive: derive, opt: opt,
    create: createCar, place: placeOnTrack, step: step, autopilot: autopilot
  };
})(globalThis.RC = globalThis.RC || {});

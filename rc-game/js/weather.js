/* Väder som roterar enligt banans klimatprofil. Ingen DOM här. */
(function (RC) {
  'use strict';

  const KINDS = {
    sol:       { label: 'Sol',        icon: '☀️', cloud: 0.05, rain: 0 },
    halvklart: { label: 'Halvklart',  icon: '⛅', cloud: 0.45, rain: 0 },
    mulet:     { label: 'Mulet',      icon: '☁️', cloud: 0.9,  rain: 0 },
    duggregn:  { label: 'Duggregn',   icon: '🌦️', cloud: 0.95, rain: 0.35 },
    regn:      { label: 'Regn',       icon: '🌧️', cloud: 1.0,  rain: 1.0 }
  };
  // Vädret rör sig stegvis – ingen direkt hoppning från sol till skyfall
  const ORDER = ['sol', 'halvklart', 'mulet', 'duggregn', 'regn'];

  function Weather(climate, seed) {
    this.climate = climate;
    this.rnd = RC.Track.mulberry(seed || (Date.now() & 0xffff));
    this.kind = this.pick(null);
    if (KINDS[this.kind].rain > 0) this.kind = 'halvklart'; // börja torrt
    this.next = this.pick(this.kind);
    this.timeLeft = this.duration();
    this.cloud = KINDS[this.kind].cloud;
    this.rain = 0;
    this.wet = 0;
    this.t = 0;
  }

  Weather.prototype.duration = function () {
    const p = this.climate.phase;
    return p[0] + this.rnd() * (p[1] - p[0]);
  };

  Weather.prototype.pick = function (from) {
    const w = this.climate.kinds;
    const cand = [];
    for (const k of ORDER) {
      if (!w[k] || k === from) continue;
      // grannar i ORDER är troligast
      const dist = from ? Math.abs(ORDER.indexOf(k) - ORDER.indexOf(from)) : 1;
      if (dist > 2) continue;
      cand.push([k, w[k] / dist]);
    }
    let sum = 0;
    for (const c of cand) sum += c[1];
    let r = this.rnd() * sum;
    for (const c of cand) { r -= c[1]; if (r <= 0) return c[0]; }
    return cand[cand.length - 1][0];
  };

  Weather.prototype.update = function (dt) {
    this.t += dt;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.kind = this.next;
      this.next = this.pick(this.kind);
      this.timeLeft = this.duration();
    }
    const k = KINDS[this.kind];
    const ease = Math.min(1, dt / 6);
    this.cloud += (k.cloud - this.cloud) * ease;
    this.rain += (k.rain - this.rain) * ease;
    if (this.rain > 0.03) this.wet += this.rain * dt / 26;
    else this.wet -= dt / 70 * (1.5 - this.cloud); // solen torkar upp fortare
    this.wet = Math.max(0, Math.min(1, this.wet));
  };

  Weather.prototype.info = function () { return KINDS[this.kind]; };
  Weather.prototype.nextInfo = function () { return KINDS[this.next]; };

  RC.Weather = Weather;
  RC.WeatherKinds = KINDS;
})(globalThis.RC = globalThis.RC || {});

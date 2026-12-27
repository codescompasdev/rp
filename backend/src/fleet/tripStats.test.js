import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTripStats, haversineM } from "./tripStats.js";
const T0 = Date.UTC(2026, 11, 28, 6, 0, 0);
function rng(seed) {
  return () => {
    seed = seed + 1831565813 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
class Sim {
  constructor(r, noiseM = 4, step = 5) {
    this.r = r;
    this.noiseM = noiseM;
    this.step = step;
  }
  pts = [];
  t = T0;
  lat = 43.8169;
  lon = 18.5695;
  heading = 0;
  trueM = 0;
  ex = 0;
  ey = 0;
  emit(speed) {
    this.ex = 0.9 * this.ex + 0.436 * gauss(this.r) * this.noiseM;
    this.ey = 0.9 * this.ey + 0.436 * gauss(this.r) * this.noiseM;
    this.pts.push({
      t: this.t,
      acc: 5 + this.r() * 8,
      lat: this.lat + this.ey / 111195,
      lon: this.lon + this.ex / (111195 * Math.cos(this.lat * Math.PI / 180)),
      speed: Math.max(0, speed + (speed > 0 ? gauss(this.r) * 0.3 : Math.abs(gauss(this.r)) * 0.2))
    });
  }
  drive(seconds, kmh, silent = false) {
    const v = kmh / 3.6;
    for (let s = 1; s <= seconds; s++) {
      this.heading += gauss(this.r) * 0.03;
      this.lat += v * Math.cos(this.heading) / 111195;
      this.lon += v * Math.sin(this.heading) / (111195 * Math.cos(this.lat * Math.PI / 180));
      this.trueM += v;
      this.t += 1e3;
      if (!silent && s % this.step === 0) this.emit(v);
    }
  }
  stand(seconds, silent = false) {
    for (let s = 1; s <= seconds; s++) {
      this.t += 1e3;
      if (!silent && s % this.step === 0) this.emit(0);
    }
  }
}
const pct = (a, b) => Math.abs(a - b) / b * 100;
test("kilometri i brzine: greška ispod 2 % na smjeni od nekoliko sati", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const s = new Sim(rng(seed));
    s.stand(600);
    s.drive(3600, 60);
    s.stand(900);
    s.drive(1800, 40);
    s.stand(1200);
    s.drive(3600, 80);
    const r = computeTripStats(s.pts);
    assert.ok(pct(r.distanceM, s.trueM) < 2, `seed ${seed}: ${r.distanceM} m umjesto ${s.trueM}`);
    assert.ok(pct(r.movingS, 9e3) < 2, `seed ${seed}: vožnja ${r.movingS} s umjesto 9000`);
    assert.ok(pct(r.stoppedS, 2700) < 5, `seed ${seed}: stajanje ${r.stoppedS} s umjesto 2700`);
    assert.ok(pct(r.avgMovingKmh, s.trueM / 9e3 * 3.6) < 3);
    assert.ok(r.maxKmh > 78 && r.maxKmh < 84, `seed ${seed}: max ${r.maxKmh}`);
    assert.equal(r.stops.length, 3);
    assert.equal(r.overspeedS, 0);
  }
});
test("kamion koji stoji 10 sati ne pravi kilometre", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = new Sim(rng(seed), 6);
    s.stand(36e3);
    const r = computeTripStats(s.pts);
    assert.ok(r.distanceM < 300, `seed ${seed}: izmišljeno ${r.distanceM} m`);
    assert.equal(r.stops.length >= 1, true);
  }
});
test("spora vožnja kroz grad se ipak računa", () => {
  const s = new Sim(rng(9));
  s.drive(1800, 8);
  const r = computeTripStats(s.pts);
  assert.ok(pct(r.distanceM, s.trueM) < 6, `${r.distanceM} umjesto ${s.trueM}`);
});
test("skok GPS-a od 40 km se odbacuje i ne diže maksimalnu brzinu", () => {
  const s = new Sim(rng(3));
  s.drive(1800, 50);
  const clean = computeTripStats(s.pts);
  const bad = s.pts.map((p) => ({ ...p }));
  bad[100].lat += 0.36;
  bad[200].speed = 60;
  const r = computeTripStats(bad);
  assert.ok(pct(r.distanceM, clean.distanceM) < 1);
  assert.ok(r.maxKmh < 56, `max ${r.maxKmh}`);
});
test("pogrešna prva tačka ne poništi cijelu smjenu", () => {
  const s = new Sim(rng(4));
  s.drive(1800, 50);
  const r = computeTripStats([{ t: T0 + 1, lat: 45.8, lon: 15.9, speed: 0, acc: 10 }, ...s.pts]);
  assert.ok(pct(r.distanceM, s.trueM) < 3, `${r.distanceM} umjesto ${s.trueM}`);
});
test("prekid signala u vožnji je odvojen, ne ulazi u izmjerene kilometre", () => {
  const s = new Sim(rng(5));
  s.drive(1200, 60);
  const a = s.trueM;
  s.drive(600, 60, true);
  s.drive(1200, 60);
  const r = computeTripStats(s.pts);
  assert.equal(r.segments.length, 2);
  assert.ok(r.gapS >= 600 && r.gapS <= 610);
  assert.ok(r.gapDistanceM > 3e3 && r.gapDistanceM <= 10200);
  assert.ok(pct(r.distanceM, a * 2) < 2.5);
});
test("tracker koji ćuti na parkingu znači stajanje, ne prekid", () => {
  const s = new Sim(rng(6));
  s.drive(900, 50);
  s.stand(60);
  s.stand(3600, true);
  s.stand(30);
  s.drive(900, 50);
  const r = computeTripStats(s.pts);
  assert.equal(r.gapS, 0);
  assert.equal(r.segments.length, 1);
  assert.equal(r.stops.length, 1);
  assert.ok(pct(r.stoppedS, 3690) < 3);
});
test("prekoračenje brzine se mjeri u sekundama", () => {
  const s = new Sim(rng(7));
  s.drive(600, 80);
  s.drive(120, 105);
  s.drive(600, 80);
  const r = computeTripStats(s.pts, { speedLimitKmh: 90 });
  assert.ok(Math.abs(r.overspeedS - 120) <= 10, `${r.overspeedS}`);
  assert.ok(r.maxKmh > 102 && r.maxKmh < 109);
});
test("redoslijed i duplikati ne mijenjaju rezultat", () => {
  const s = new Sim(rng(8));
  s.drive(1800, 60);
  s.stand(400);
  s.drive(600, 30);
  const a = computeTripStats(s.pts);
  const b = computeTripStats([...s.pts, ...s.pts.slice(50, 90)].reverse());
  assert.deepEqual({ ...b, dropped: 0 }, { ...a, dropped: 0 });
});
test("ruta je mnogo manja, a oblik ostaje", () => {
  const s = new Sim(rng(10));
  s.drive(7200, 60);
  const r = computeTripStats(s.pts);
  const kept = r.segments.flat();
  let len = 0;
  for (let i = 1; i < kept.length; i++) len += haversineM(kept[i - 1][1], kept[i - 1][2], kept[i][1], kept[i][2]);
  assert.ok(kept.length < s.pts.length / 2, `${kept.length} od ${s.pts.length}`);
  assert.ok(pct(len, r.distanceM) < 1);
});
test("prazna smjena i jedna tačka ne ruše ništa", () => {
  assert.equal(computeTripStats([]).distanceM, 0);
  const one = computeTripStats([{ t: T0, lat: 43.8, lon: 18.5 }]);
  assert.equal(one.distanceM, 0);
  assert.equal(one.avgMovingKmh, null);
  assert.deepEqual(one.segments, []);
});

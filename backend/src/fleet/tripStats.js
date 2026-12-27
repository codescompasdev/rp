const STATS_VERSION = 1;
const DEFAULTS = {
  maxAccuracyM: 50,
  maxPlausibleKmh: 150,
  minMoveM: 20,
  gapSeconds: 120,
  stopMinSeconds: 300,
  speedLimitKmh: 90,
  simplifyM: 6
};
const R = 63710088e-1;
const rad = Math.PI / 180;
function haversineM(aLat, aLon, bLat, bLon) {
  const s1 = Math.sin((bLat - aLat) * rad / 2);
  const s2 = Math.sin((bLon - aLon) * rad / 2);
  const h = s1 * s1 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
function clean(points, o) {
  const sorted = points.filter(
    (p) => Number.isFinite(p.t) && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 && !(p.lat === 0 && p.lon === 0) && (p.acc == null || p.acc <= o.maxAccuracyM)
  ).sort((a, b) => a.t - b.t);
  const maxMps = o.maxPlausibleKmh / 3.6;
  const out = [];
  let suspects = [];
  for (const p of sorted) {
    const prev = out[out.length - 1];
    if (!prev) {
      out.push(p);
      continue;
    }
    if (p.t === prev.t) continue;
    const reachable = (a, b) => haversineM(a.lat, a.lon, b.lat, b.lon) <= maxMps * (b.t - a.t) / 1e3 + o.minMoveM;
    if (reachable(prev, p)) {
      out.push(p);
      suspects = [];
      continue;
    }
    const lastSuspect = suspects[suspects.length - 1];
    suspects = lastSuspect && reachable(lastSuspect, p) ? [...suspects, p] : [p];
    if (suspects.length >= 5) {
      if (out.length === 1) out.pop();
      out.push(...suspects);
      suspects = [];
    }
  }
  return out;
}
function simplify(points, toleranceM) {
  if (points.length < 3) return points;
  const k = Math.cos(points[0][1] * rad);
  const xy = points.map((p) => [p[2] * rad * R * k, p[1] * rad * R]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = xy[a];
    const dx = xy[b][0] - ax;
    const dy = xy[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let worstD = toleranceM * toleranceM;
    for (let i = a + 1; i < b; i++) {
      const px = xy[i][0] - ax;
      const py = xy[i][1] - ay;
      const u = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
      const d = (px - u * dx) ** 2 + (py - u * dy) ** 2;
      if (d > worstD) {
        worst = i;
        worstD = d;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
const round1 = (n) => Math.round(n * 10) / 10;
function computeTripStats(input, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const pts = clean(input, o);
  const res = {
    version: STATS_VERSION,
    distanceM: 0,
    gapDistanceM: 0,
    movingS: 0,
    stoppedS: 0,
    gapS: 0,
    avgMovingKmh: null,
    avgOverallKmh: null,
    maxKmh: null,
    overspeedS: 0,
    stops: [],
    segments: [],
    used: pts.length,
    dropped: input.length - pts.length
  };
  const first = pts[0];
  if (!first) return res;
  res.startT = first.t;
  const track = (p, kmh) => [
    Math.round((p.t - first.t) / 1e3),
    +p.lat.toFixed(6),
    +p.lon.toFixed(6),
    Math.round(kmh)
  ];
  let segment = [track(first, 0)];
  let anchor = first;
  let stop = null;
  const speeds = [];
  const closeStop = () => {
    if (stop && stop.endT - stop.startT >= o.stopMinSeconds * 1e3) res.stops.push(stop);
    stop = null;
  };
  const addStopped = (from, to) => {
    res.stoppedS += (to - from) / 1e3;
    if (stop) stop.endT = to;
    else stop = { startT: from, endT: to, lat: anchor.lat, lon: anchor.lon };
  };
  let prev = first;
  for (const p of pts.slice(1)) {
    const dt = (p.t - prev.t) / 1e3;
    const moved = haversineM(anchor.lat, anchor.lon, p.lat, p.lon);
    if (dt > o.gapSeconds) {
      if (moved < 200) {
        addStopped(prev.t, p.t);
      } else {
        closeStop();
        res.gapS += dt;
        res.gapDistanceM += moved;
        res.segments.push(segment);
        segment = [track(p, 0)];
        anchor = p;
        speeds.length = 0;
      }
      prev = p;
      continue;
    }
    const slow = p.speed != null ? p.speed < 1 : true;
    const noise = Math.max(p.speed != null && slow ? 3 * o.minMoveM : o.minMoveM, Math.min(p.acc ?? 0, o.maxAccuracyM));
    if (moved < noise && (slow || moved < 3)) {
      addStopped(prev.t, p.t);
    } else {
      closeStop();
      res.movingS += dt;
      if (moved >= Math.min(noise, 10)) {
        res.distanceM += moved;
        const kmh = (p.speed ?? moved / Math.max(1, (p.t - anchor.t) / 1e3)) * 3.6;
        speeds.push(kmh);
        if (kmh > o.speedLimitKmh) res.overspeedS += dt;
        if (speeds.length >= 3) {
          const m = speeds.slice(-3).sort((a, b) => a - b)[1];
          res.maxKmh = Math.max(res.maxKmh ?? 0, m);
        }
        segment.push(track(p, kmh));
        anchor = p;
      }
    }
    prev = p;
  }
  closeStop();
  res.segments.push(segment);
  res.segments = res.segments.filter((s) => s.length > 1).map((s) => simplify(s, o.simplifyM));
  const total = res.movingS + res.stoppedS;
  if (res.movingS >= 60) res.avgMovingKmh = round1(res.distanceM / res.movingS * 3.6);
  if (total >= 60) res.avgOverallKmh = round1(res.distanceM / total * 3.6);
  if (res.maxKmh != null) res.maxKmh = round1(res.maxKmh);
  for (const k of ["distanceM", "gapDistanceM", "movingS", "stoppedS", "gapS", "overspeedS"])
    res[k] = Math.round(res[k]);
  return res;
}
export {
  DEFAULTS,
  STATS_VERSION,
  computeTripStats,
  haversineM
};

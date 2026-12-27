// Course shape and bike physics. No three.js or DOM here: the renderer and the test both read this file.
// s = metres down the course (world z = -s), x = world x, d = x - cx(s) = metres right of the ridge line.
export const TAU = Math.PI * 2, G = 12;
const L = 320, LIP0 = 220, RAMP = 48;
export const lipAt = k => LIP0 + k * L;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = t => (t = clamp(t, 0, 1), t * t * (3 - 2 * t));
export const hash = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}

// The course: stretches, and what waits between one landing and the next ramp. Gap k starts at lipAt(k).
export const FINISH = 2040;
export const SECTIONS = [[0, '天脊'], [330, '石灰崖'], [650, '高原牧場'], [970, '天空之橋'], [1290, '鐘樓林'], [1610, '倒懸城'], [1930, '最後俯衝']];
export const FORKS = [425, 1395], LOGS = [100, 350, 665, 1325, 1965], BRIDGES = [2, 4];
export const TOWER = 1450; // the clock tower the trail rides through
const bump = t => t > -1 && t < 1 ? (1 - t * t) ** 2 : 0;
export const bridge = s => { let b = 0; for (const k of BRIDGES) { const v = s - lipAt(k); b = Math.max(b, smooth((v - 108) / 8) * (1 - smooth((v - 222) / 8))); } return b; };
export const split = s => { let d = 0; for (const f of FORKS) d = Math.max(d, 3.6 * bump((s - f) / 42)); return d; }; // how far each branch swings out around a boulder
const bendOf = k => k < 0 || BRIDGES.includes(k) ? 0 : (k % 2 ? 1 : -1) * (12 + 5 * hash(k, 3));
const nearLip = s => { const k = Math.max(0, Math.round((s - LIP0) / L)); return [k, s - lipAt(k)]; };

export function cx(s) {
  const k = Math.floor((s - LIP0) / L), b = clamp((s - lipAt(k) - 110) / 155, 0, 1);
  return 170 * Math.sin(s / 420) + bendOf(k) * Math.sin(Math.PI * b) ** 2;
}
export const tangent = s => Math.atan(cx(s + .5) - cx(s - .5));
export const halfWidth = s => { const [, u] = nearLip(s); return Math.max(4.5, 8 - s * .0008) + 3.5 * smooth((u + 20) / 30) * (1 - smooth((u - 95) / 40)) + split(s) * .8 - 3.8 * bridge(s); };
export const hill = s => { const [, u] = nearLip(s); return smooth((u + 155) / 50) * (1 - smooth((u + 26) / 24)) * (1 - bridge(s)); };
export const shelf = s => { const [, u] = nearLip(s); return smooth((u + 80) / 14) * (1 - smooth((u + 26) / 14)); };
export const edgeLeft = s => halfWidth(s) + 10 * shelf(s) + (1.7 * noise(s / 9, 5) + .7 * noise(s / 2.7, 9)) * (1 - bridge(s)); // ragged lip of the cliff
export function base(s) {
  const [k, u] = nearLip(s);
  let y = -.09 * s - 10 * k + .8 * Math.sin(s / 23) * smooth((Math.abs(u - 25) - 85) / 20);
  if (u > 0) y += 9 - 5 * smooth(u / 8) - 14 * smooth((u - 35) / 70);
  else if (u > -RAMP) y += 9 * ((u + RAMP) / RAMP) ** 2;
  return y;
}
export function height(s, x) {
  const d = x - cx(s), w = halfWidth(s), span = bridge(s);
  let y = base(s) - .02 * (1 - span) * Math.min(d * d, w * w);
  if (d < -w) {
    const e = -d - w, c = Math.max(0, -d - edgeLeft(s));
    y -= 2.5 * shelf(s) * smooth(e / 4) + .12 * Math.min(e, 3) + Math.min(300, .6 * c + .9 * c * c);
  } else if (d > w) {
    const e = d - w, h = hill(s), up = 60 * Math.tanh(1.1 * (Math.sqrt(e * e + 16) - 4) / 60);
    y += h * (up * (1 - smooth((e - 55) / 130)) - Math.max(0, e - 110) * 1.1) - (1 - h) * 1.1 * (Math.sqrt(e * e + 9) - 3) + (noise(x / 7, s / 7) - .5) * Math.min(3, e * .15);
    const gully = 1 - Math.abs(2 * noise(s / 17 + e * .012, e / 60 + 4) - 1); // rain-cut folds running down the slope
    y -= gully * gully * Math.min(8, e * .17) + (noise(s / 5.3, x / 9) - .5) * Math.min(2, e * .08) + span * Math.min(300, .6 * e + .9 * e * e);
  }
  return y;
}

export const create = (s = 0) => ({ s, x: cx(s), y: base(s), a: tangent(s), v: 16, vy: 0, lean: 0, air: false, airT: 0, spin: 0, tricks: 0, bonus: 0, t: 0, hopped: true, over: null, event: null });

// input: { steer: -1..1, brake, hop }. On the ground steer turns; well clear of the ground it spins the bike.
// p.ghost marks the red rider, who ignores obstacles and the finish line.
export function step(p, input, dt) {
  p.event = null; if (!p.over) p.t += dt;
  if (p.over === 'fall') {
    p.vy -= G * dt; p.y += p.vy * dt; p.s += p.v * Math.cos(p.a) * dt; p.x += p.v * Math.sin(p.a) * dt;
    if (p.y < height(p.s, p.x) + 3) p.x += Math.sign(p.x - cx(p.s)) * 14 * dt; // slide off the rock face, not through it
    p.y = Math.max(p.y, height(p.s, p.x) + .5); return p;
  }
  if (p.over) p.v *= Math.exp((p.over === 'finish' ? -.9 : -3) * dt);
  const steer = p.over ? 0 : input.steer;
  p.lean += (steer - p.lean) * Math.min(1, 8 * dt);
  if (p.air) {
    p.airT += dt;
    if (steer && p.airT > .2 && p.y > height(p.s, p.x) + 1.2) p.spin += steer * 4.6 * dt;
    else { const e = Math.round(p.spin / TAU) * TAU - p.spin; p.spin += clamp(e, -2.5 * dt, 2.5 * dt); }
  } else {
    const t = tangent(p.s), cross = height(p.s, p.x + .5) - height(p.s, p.x - .5);
    p.a += (p.lean * .85 + (t - p.a) * 1.35 - clamp(cross, -1, 1) * .9) * dt;
    p.a = clamp(p.a, t - .8, t + .8);
    const slope = (height(p.s + Math.cos(p.a), p.x + Math.sin(p.a)) - p.y);
    if (!p.over) p.v = Math.max(6, p.v + (Math.min(6, 3 + p.s * .0006) - G * clamp(slope, -1, 1) - .0056 * p.v * p.v - (input.brake ? 9 : 0)) * dt);
  }
  const from = height(p.s, p.x), s0 = p.s;
  if (!input.hop) p.hopped = false;
  else if (!p.air && !p.hopped && !p.over) { p.vy += 4.2; p.hopped = true; p.event = 'hop'; }
  p.s += p.v * Math.cos(p.a) * dt; p.x += p.v * Math.sin(p.a) * dt;
  const g = height(p.s, p.x), fly = p.y + p.vy * dt - .5 * G * dt * dt;
  if (fly > g + .002) {
    if (!p.air) { p.air = true; p.airT = 0; p.spin = 0; }
    p.y = fly; p.vy -= G * dt;
  } else {
    if (p.air) {
      const n = Math.round(p.spin / TAU), off = Math.abs(p.spin - n * TAU);
      p.air = false;
      if (!p.over && p.airT > 1.2) { // a kicker, not a hop
        if (off > .9) { p.over = 'crash'; p.event = 'crash'; }
        else { p.event = 'land'; p.tricks += Math.abs(n); p.gain = n ? 500 * n * n : 50; p.turns = Math.abs(n); p.bonus += p.gain; }
      }
      p.spin -= n * TAU;
    } else p.spin *= Math.exp(-8 * dt);
    p.vy = (g - from) / dt; // along the slope just ridden, so a landing does not bounce
    p.y = g;
  }
  const d = p.x - cx(p.s), w = halfWidth(p.s), up = p.y - g;
  if (!p.over && !p.ghost) {
    if (up < 1.7 && FORKS.some(f => Math.abs(p.s - f) < 1.5 && Math.abs(d) < 1.4)) p.over = p.event = 'rock';
    if (up < .3 && Math.abs(d) < 2.6 && LOGS.some(l => s0 < l && p.s >= l)) { p.v *= .5; p.event = 'log'; }
    if (p.s >= FINISH) p.over = p.event = 'finish';
  }
  if (!p.over && shelf(p.s) > .5 && (d < -w - 2.2 || d > w + 3)) { p.over = p.event = 'crowd'; }
  if (!p.over && p.y < base(p.s) - 14 && Math.abs(d) > w) { p.over = 'fall'; p.event = 'fall'; p.vy = Math.min(p.vy, -6); }
  return p;
}

// Rides the ridge line and throws one 360 per jump: the red rider, the title-screen demo and the test use it.
export function autopilot(p) {
  if (p.air) return { steer: p.airT > .2 && p.y > height(p.s, p.x) + 1.2 && Math.abs(p.spin) < TAU - .6 ? 1 : 0, brake: false, hop: false };
  const lane = s => cx(s) + split(s) * (Math.round(p.s / 1000) % 2 ? 1 : -1), ahead = p.s + p.v * .35;
  const want = Math.atan(lane(ahead + .5) - lane(ahead - .5)) - clamp((p.x - lane(p.s)) * .1, -.4, .4);
  return { steer: clamp((want - p.a) * 6, -1, 1), brake: false, hop: LOGS.some(l => l > p.s && l - p.s < p.v * .3) };
}
export const score = p => Math.floor(Math.max(0, p.s)) + p.bonus + (p.over === 'finish' ? Math.max(0, Math.round((120 - p.t) * 50)) : 0);

// What the rider is warned about, in order.
export const CALLS = [
  ...FORKS.map(s => [s - 14, '左右擇一', '◇']), ...LOGS.map(s => [s, '跳過木頭', '↑']), ...BRIDGES.map(k => [lipAt(k) + 110, '窄橋，走中間', '‖']),
  ...[0, 1, 2, 3, 4, 5].map(k => [lipAt(k), '起跳', '↑']), ...[0, 1, 3].map(k => [lipAt(k) + 125, bendOf(k) < 0 ? '左彎' : '右彎', bendOf(k) < 0 ? '←' : '→']), [FINISH, '終點', '⚑'],
].sort((a, b) => a[0] - b[0]);

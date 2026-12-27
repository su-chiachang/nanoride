// node test.mjs
import assert from 'node:assert';
import { create, step, autopilot, score, TAU, lipAt, cx, height, FINISH, FORKS, LOGS, BRIDGES } from './sim.js';
const dt = 1 / 120;
const run = (secs, control, p = create()) => { const lands = []; let top = 0, logs = 0; for (let t = 0; t < secs && !p.over; t += dt) { step(p, control(p), dt); top = Math.max(top, p.v); if (p.event === 'land') lands.push(+p.airT.toFixed(2)); if (p.event === 'log') logs++; } return { p, lands, top, logs }; };
const from = (s, v = 24) => Object.assign(create(s), { v });

const auto = run(300, autopilot);
console.log('autopilot', JSON.stringify({ s: auto.p.s | 0, over: auto.p.over, t: auto.p.t.toFixed(1), tricks: auto.p.tricks, logs: auto.logs, top: auto.top.toFixed(1), air: auto.lands, score: score(auto.p) }));
assert.equal(auto.p.over, 'finish', 'autopilot reaches the finish');
assert.equal(auto.p.tricks, 6, 'a 360 on every kicker'); assert.equal(auto.logs, 0, 'every log is cleared');
assert.ok(auto.lands.every(a => a > 1.4 && a < 4), 'airtime stays playable');

// A person on a keyboard: full left or right only, and 0.12 s behind what they see.
export const human = (dead, lag = 14) => { const seen = []; return p => { seen.push(autopilot(p)); const s = seen.length > lag ? seen.shift() : seen[0]; return { steer: s.steer > dead ? 1 : s.steer < -dead ? -1 : 0, hop: s.hop }; }; };
for (const dead of [.2, .5, .9]) { const h = run(300, human(dead)); console.log('keyboard rider', dead, h.p.over, h.p.s | 0, h.p.t.toFixed(1), 'tricks', h.p.tricks, 'logs hit', h.logs); assert.equal(h.p.over, 'finish', 'a slow, clumsy keyboard rider can finish'); }

const ghost = Object.assign(create(), { ghost: true }); for (let t = 0; t < 300; t += dt) step(ghost, autopilot(ghost), dt);
assert.equal(ghost.over, null, 'the red rider keeps going past the finish');

const idle = run(60, () => ({ steer: 0 }));
console.log('hands off', idle.p.over, idle.p.s | 0); assert.ok(['fall', 'rock', 'crowd'].includes(idle.p.over), 'not steering loses');

const left = run(30, () => ({ steer: -1 }));
console.log('hard left', left.p.over, left.p.s | 0); assert.ok(left.p.over && left.p.s < lipAt(0), 'hard left goes off the cliff');
for (let i = 0; i < 240; i++) { step(left.p, { steer: 0 }, dt); if (left.p.over === 'fall') assert.ok(left.p.y >= height(left.p.s, left.p.x), 'falls outside the rock'); }

const half = run(30, p => p.air ? { steer: p.airT > 1.35 ? 1 : 0 } : autopilot(p));
console.log('late spin', half.p.over, (half.p.spin / TAU).toFixed(2)); assert.equal(half.p.over, 'crash', 'landing sideways crashes');

const center = p => ({ steer: Math.max(-1, Math.min(1, (Math.atan(cx(p.s + 9) - cx(p.s + 8)) - (p.x - cx(p.s)) * .1 - p.a) * 6)) });
for (const f of FORKS) assert.equal(run(4, center, from(f - 40)).p.over, 'rock', 'riding the middle of a fork hits the boulder');
assert.equal(run(1.2, center, from(LOGS[0] - 15)).logs, 1, 'a log catches a rider who does not hop');
const hop = run(1.2, p => ({ ...center(p), hop: LOGS[0] - p.s < 7 }), from(LOGS[0] - 15)); assert.equal(hop.logs, 0, 'a hop clears it');
for (const side of [-1, 1]) assert.equal(run(5, () => ({ steer: side }), from(lipAt(BRIDGES[0]) + 125)).p.over, 'fall', 'the bridge has a drop on both sides');

for (let s = 1; s < FINISH + 200; s += .5) assert.ok(Math.abs(cx(s + .5) - cx(s)) < .6 && Math.abs(height(s + .5, cx(s + .5)) - height(s, cx(s))) < 1.1, 'ridge line has no jumps at ' + s);
console.log('ok');

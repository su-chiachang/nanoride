// Everything you ride past: sky, town, ridge, plants, crowd, mud. Shapes come from sim.js, surfaces from tex/ (grown with MapSynth).
import { cx, halfWidth, edgeLeft, hill, shelf, base, height, tangent, noise, hash, smooth, lipAt, bridge, split, FORKS, LOGS, BRIDGES, TOWER, FINISH, TAU } from './sim.js';

export const HAZE = [.42, .62, .84];

export async function createWorld(THREE, mergeGeometries, renderer, scene, low) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z), rand = (a, b) => a + Math.random() * (b - a), Y = V(0, 1, 0);
  const haze = new THREE.Color(...HAZE), time = { value: 0 }, lively = { value: 1 };

  // ---------- geometry kit ----------
  function paint(g, color, keepUv) {
    g = g.index ? g.toNonIndexed() : g; if (!keepUv) g.deleteAttribute('uv');
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  const move = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
  const at = (g, color, ...where) => move(paint(g, color), ...where);
  function rod(a, b, r1, r2, color, seg = 10) {
    a = V(...a); b = V(...b); const d = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r2, r1, d.length(), seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
    return paint(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
  }
  const ball = (p, r, color, sx = 1, sy = 1, sz = 1, seg = 14) => paint(new THREE.SphereGeometry(r, seg, Math.ceil(seg * .7)).scale(sx, sy, sz).translate(...p), color);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const mat = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, ...o });
  function canvasTex(size, draw) {
    const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  const swap = (s, pairs) => { for (const [stage, a, b] of pairs) s[stage] = s[stage].replace(a, b); };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), C = new THREE.Color(), P0 = V(0, 0, 0), S0 = V(1, 1, 1);
  const put = (mesh, i, x, y, z, ry, sx, sy = sx, sz = sx, color, rx = 0) => { mesh.setMatrixAt(i, M.compose(P0.set(x, y, z), Q.setFromEuler(E.set(rx, ry, 0)), S0.set(sx, sy, sz))); if (color) mesh.setColorAt(i, color); };

  // ---------- textures ----------
  const loader = new THREE.TextureLoader();
  const load = async (name, srgb, flipY) => { const t = await loader.loadAsync(`./tex/${name}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.flipY = flipY; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  const [turf, turfN, mud, mudN, rock, rockN, bark] = await Promise.all([['turf_diff', 1, false], ['turf_nh', 0, false], ['mud_diff', 1, false], ['mud_nh', 0, false], ['rock_diff', 1, true], ['rock_nh', 0, true], ['bark_diff', 1, true]].map(a => load(...a)));

  // ---------- sky, also the light that puddles reflect ----------
  const sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { haze: { value: haze } },
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 d;uniform vec3 haze;
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float f(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*n(p);p=p*2.1+3.;a*=.5;}return s;}
    void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 c=mix(haze,vec3(.035,.17,.46),pow(smoothstep(0.,.75,y),.55));
    vec2 p=vec2(atan(v.x,-v.z)*7.,y*21.);float puff=f(p)+.35*n(p*.45+9.)-.12;
    float m=smoothstep(.6,.8,puff)*smoothstep(.02,.09,y)*(1.-smoothstep(.22,.42,y));
    float lit=smoothstep(-.06,.14,f(p)-f(p+vec2(.25,.5)));
    c=mix(c,mix(vec3(.5,.62,.8),vec3(1.3,1.2,1.08),lit),m*.93);gl_FragColor=vec4(c,1.);}` }));
  const envScene = new THREE.Scene(); envScene.add(sky);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(envScene, 0, 1, 9000).texture; scene.environmentIntensity = .75;
  scene.add(sky);

  let skin, gable, stoneMat, minster; // the town's kit, reused by the bridges, the clock tower and the folded city

  // ---------- town and country, 800 m blocks on the plain below ----------
  const plain = new THREE.Group(); scene.add(plain);
  const BLOCK = 800, slots = [], NX = low ? 7 : 9, NZ = low ? 7 : 9;
  {
    // one atlas: plaster front, clay tiles, cathedral stone, slate
    const atlas = canvasTex(1024, (g, n) => {
      const h = n / 2, speck = (x, y, c, k) => { for (let i = 0; i < k; i++) { g.fillStyle = c[i % c.length]; g.fillRect(x + rand(0, h - 6), y + rand(0, h - 3), rand(2, 7), rand(1, 4)); } };
      g.fillStyle = '#dcd3c4'; g.fillRect(0, 0, h, h); speck(0, 0, ['#cfc4b1', '#e6dfd2', '#c4b8a4'], 1600);
      g.fillStyle = '#9d907e'; g.fillRect(0, h - 40, h, 40);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const x = 30 + c * 125, y = 40 + r * 150; g.fillStyle = '#f4efe6'; g.fillRect(x - 7, y - 7, 76, 104); g.fillStyle = '#27313b'; g.fillRect(x, y, 62, 90); g.fillStyle = '#51677a'; g.fillRect(x + 3, y + 3, 26, 40); g.fillStyle = '#f4efe6'; g.fillRect(x + 28, y, 5, 90); g.fillRect(x, y + 42, 62, 5); g.fillStyle = ['#4d6b58', '#75483b', '#56657a'][(r + c) % 3]; g.fillRect(x - 25, y, 17, 90); g.fillRect(x + 70, y, 17, 90); }
      g.fillStyle = '#a35f48'; g.fillRect(h, 0, h, h);
      for (let r = 0; r < 34; r++) for (let c = 0; c < 34; c++) { const v = rand(-24, 24) | 0; g.fillStyle = `rgb(${163 + v},${92 + v * .8 | 0},${68 + v * .7 | 0})`; g.fillRect(h + c * 15.1 + (r % 2) * 7, r * 15.1, 14, 13); g.fillStyle = '#5a332a80'; g.fillRect(h + c * 15.1, r * 15.1 + 12, 15, 3); }
      g.fillStyle = '#c2ab88'; g.fillRect(0, h, h, h);
      for (let r = 0; r < 32; r++) for (let c = 0; c < 11; c++) { const v = rand(-16, 14) | 0; g.fillStyle = `rgb(${192 + v},${168 + v},${134 + v})`; g.fillRect(c * 48 + (r % 2) * 22, h + r * 16, 46, 14); }
      for (let c = 0; c < 3; c++) { const x = 38 + c * 164; for (const [y, t] of [[h + 60, 190], [h + 300, 190]]) { g.fillStyle = '#e0ceb0'; g.beginPath(); g.moveTo(x - 10, y + t + 8); g.lineTo(x - 10, y + 50); g.lineTo(x + 54, y - 34); g.lineTo(x + 118, y + 50); g.lineTo(x + 118, y + t + 8); g.fill(); g.fillStyle = '#23242c'; g.beginPath(); g.moveTo(x, y + t); g.lineTo(x, y + 50); g.lineTo(x + 54, y - 18); g.lineTo(x + 108, y + 50); g.lineTo(x + 108, y + t); g.fill(); g.fillStyle = '#cbb591'; for (const q of [34, 68]) g.fillRect(x + q, y + 20, 7, t - 20); g.fillRect(x, y + 95, 108, 6); } }
      g.fillStyle = '#5a646f'; g.fillRect(h, h, h, h);
      for (let r = 0; r < 40; r++) for (let c = 0; c < 30; c++) { const v = rand(-14, 14) | 0; g.fillStyle = `rgb(${88 + v},${98 + v},${110 + v})`; g.fillRect(h + c * 17 + (r % 2) * 8, h + r * 12.8, 16, 11); }
    });
    const REGION = { wall: [0, .5], tile: [.5, .5], stone: [0, 0], slate: [.5, 0] };
    skin = (g, region, color = 0xffffff) => { g = paint(g, color, true); const [u, v] = REGION[region], a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, u + .005 + (a.getX(i) % 1.0001) * .49, v + .005 + (a.getY(i) % 1.0001) * .49); return g; };
    const flat = (pts, uv) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2)); g.computeVertexNormals(); return g; };
    gable = (w, d, y, h, o = .06) => { // two slopes and two end walls
      const a = w / 2 + o, b = d / 2 + o, q = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]], slope = s => flat(s > 0 ? [[a, y, b], [a, y, -b], [0, y + h, -b], [a, y, b], [0, y + h, -b], [0, y + h, b]] : [[-a, y, -b], [-a, y, b], [0, y + h, b], [-a, y, -b], [0, y + h, b], [0, y + h, -b]], q);
      return { slopes: [slope(1), slope(-1)], ends: [flat([[-w / 2, y, d / 2], [w / 2, y, d / 2], [0, y + h, d / 2]], [[0, 0], [.4, 0], [.2, .1]]), flat([[w / 2, y, -d / 2], [-w / 2, y, -d / 2], [0, y + h, -d / 2]], [[0, 0], [.4, 0], [.2, .1]])] };
    };
    const g1 = gable(1, 1, 1, .62), house = mergeGeometries([skin(move(box(1, 1, 1), 0, .5, 0), 'wall'), ...g1.slopes.map(g => skin(g, 'tile')), ...g1.ends.map(g => skin(g, 'wall')), skin(move(box(.13, .5, .1), .26, 1.5, .25), 'tile', 0xb09a90)]);

    const parts = [], S = (g, r, ...w) => parts.push(skin(move(g, ...w), r));
    const tower = (x, z, w, h, sp) => {
      for (let k = 0; k < 3; k++) S(box(w * (1 - k * .06), h / 3, w * (1 - k * .06)), 'stone', x, h * (k + .5) / 3, z);
      for (let k = 1; k <= 3; k++) S(box(w * 1.06, h * .018, w * 1.06), 'stone', x, h * k / 3, z);
      S(new THREE.ConeGeometry(w * .52, sp, 8), 'slate', x, h + sp / 2, z);
      for (const i of [-1, 1]) for (const j of [-1, 1]) { S(box(w * .17, h, w * .17), 'stone', x + i * w * .5, h / 2, z + j * w * .5); S(new THREE.ConeGeometry(w * .13, sp * .42, 6), 'slate', x + i * w * .5, h + sp * .21, z + j * w * .5); }
    };
    S(box(24, 40, 84), 'stone', 0, 20, 0); S(box(68, 36, 22), 'stone', 0, 18, -12); S(box(42, 20, 80), 'stone', 0, 10, 0);
    for (const g of gable(24, 84, 40, 18, 1).slopes) parts.push(skin(g, 'slate')); for (const g of gable(22, 68, 36, 16, 1).slopes) parts.push(skin(move(g, 0, 0, -12, 0, Math.PI / 2), 'slate'));
    for (let i = -3; i <= 3; i++) for (const x of [-1, 1]) { S(box(3, 30, 3), 'stone', x * 23, 15, i * 12); S(new THREE.ConeGeometry(2.2, 10, 4), 'stone', x * 23, 35, i * 12); S(box(13, 2, 1.6), 'stone', x * 17, 30, i * 12, 0, 0, -x * .6); }
    tower(-14, 44, 16, 78, 40); tower(14, 44, 16, 78, 40); tower(0, -12, 19, 92, 66);
    minster = mergeGeometries(parts);
    const farTree = mergeGeometries([[0, .62, 0, .5], [.25, .42, .18, .36], [-.24, .4, -.15, .38]].map(([x, y, z, r]) => paint(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), 0xffffff)));

    const spots = [[-210, -230, 1.25, .4], [200, 20, 1.05, 1.57], [-100, 240, 1.15, 3.14], [300, -310, .75, .2]];
    const list = { town: [], country: [] }, trees = { town: [], country: [] }, clear = (x, z) => spots.every(o => Math.hypot(o[0] - x, o[1] - z) > 66 * o[2]);
    for (let i = 0; i < 11; i++) for (let j = 0; j < 14; j++) { // closed courtyards of row houses along real streets
      const x0 = -400 + i * 72.7 + 7, z0 = -400 + j * 57.1 + 6, w = 58, d = 45;
      if (hash(i, j + 40) < .07) { for (let k = 0; k < 16; k++) trees.town.push([x0 + rand(0, w), z0 + rand(0, d), rand(7, 13)]); continue; }
      const row = (n, f) => { for (let k = 0; k < n; k++) if (Math.random() > .05) { const [x, z, wide, deep, r] = f((k + .5) / n); if (clear(x, z)) list.town.push([x, z, wide, rand(9, 18), deep, r]); } };
      row(4, t => [x0 + t * w, z0 + 5.5, 11, w / 4, Math.PI / 2]); row(4, t => [x0 + t * w, z0 + d - 5.5, 11, w / 4, Math.PI / 2]);
      row(2, t => [x0 + 5.5, z0 + 11 + t * (d - 22), 11, (d - 22) / 2, 0]); row(2, t => [x0 + w - 5.5, z0 + 11 + t * (d - 22), 11, (d - 22) / 2, 0]);
      for (let k = 0; k < 3; k++) if (clear(x0 + w / 2, z0 + d / 2)) trees.town.push([x0 + rand(15, w - 15), z0 + rand(14, d - 14), rand(5, 9)]);
    }
    const fields = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 7; j++) fields.push([-400 + i * 133, -400 + j * 114, 133, 114, Math.random()]);
    for (const [x, z, w, d, r] of fields) {
      if (r < .24) for (let k = 0; k < 42; k++) trees.country.push([x + rand(4, w - 4), z + rand(4, d - 4), rand(9, 18)]);
      else { for (let k = 0; k < 9; k++) trees.country.push([x + rand(0, w), z + rand(-3, 3), rand(5, 10)]); if (r > .84) for (let k = 0; k < 10; k++) list.country.push([x + rand(10, w - 10), z + rand(10, d - 10), rand(8, 11), rand(6, 9), rand(10, 17), rand(0, 6)]); }
    }
    const px = (g, n) => { g.scale(n / 800, n / 800); g.translate(400, 400); };
    const spotsOn = (g, a) => { for (const [x, z, k] of a) { g.fillStyle = '#1a2a1470'; g.beginPath(); g.arc(x - 2, z, k * .55, 0, 7); g.fill(); g.fillStyle = ['#2f4a22', '#3b5a29', '#28401d'][k * 7 % 3 | 0]; g.beginPath(); g.arc(x, z, k * .5, 0, 7); g.fill(); } };
    const roofs = (g, a) => { for (const [x, z, w, , d, r] of a) { g.save(); g.translate(x, z); g.rotate(-r); g.fillStyle = '#2a2a2c90'; g.fillRect(-w / 2 - 4, -d / 2, w + 4, d); g.fillStyle = ['#8f5542', '#a4664e', '#7a4a3c', '#6d6560'][x * 13 & 3]; g.fillRect(-w / 2, -d / 2, w, d); g.fillStyle = '#ffffff20'; g.fillRect(0, -d / 2, w / 2, d); g.restore(); } };
    const maps = {
      town: canvasTex(2048, (g, n) => { px(g, n); g.fillStyle = '#8d867b'; g.fillRect(-400, -400, 800, 800); for (let i = 0; i < 11; i++) for (let j = 0; j < 14; j++) { g.fillStyle = ['#5b7040', '#6d7b4c', '#827a63'][(i * 3 + j) % 3]; g.fillRect(-393 + i * 72.7, -394 + j * 57.1, 58, 45); } for (const [x, z, k] of spots) { g.fillStyle = '#a89d8a'; g.beginPath(); g.arc(x, z, 64 * k, 0, 7); g.fill(); } roofs(g, list.town); spotsOn(g, trees.town); }),
      country: canvasTex(2048, (g, n) => { px(g, n); g.fillStyle = '#51703a'; g.fillRect(-400, -400, 800, 800); for (const [x, z, w, d, r] of fields) { g.fillStyle = r < .24 ? '#30481f' : ['#6f8a42', '#8f9a50', '#b3a261', '#587a3a', '#7c6a48', '#648540'][r * 37 % 6 | 0]; g.fillRect(x, z, w, d); g.strokeStyle = '#ffffff14'; g.lineWidth = 1.5; for (let k = 4; k < w; k += 7) { g.beginPath(); g.moveTo(x + k, z); g.lineTo(x + k, z + d); g.stroke(); } g.strokeStyle = '#2f4722'; g.lineWidth = 3; g.strokeRect(x, z, w, d); } g.strokeStyle = '#b9ad95'; g.lineWidth = 7; g.beginPath(); g.moveTo(-400, 0); g.bezierCurveTo(-150, 90, 120, -110, 400, 0); g.moveTo(0, -400); g.bezierCurveTo(70, -150, -60, 160, 0, 400); g.stroke(); roofs(g, list.country); spotsOn(g, trees.country); }),
    };
    const inst = (geo, material, rows, fn) => { const m = new THREE.InstancedMesh(geo, material, rows.length); rows.forEach((r, i) => fn(m, i, r)); m.computeBoundingSphere(); return m; };
    stoneMat = mat({ map: atlas }); const leafMat = mat({ roughness: 1 });
    const houses = a => inst(house, stoneMat, a, (m, i, [x, z, w, h, d, r]) => put(m, i, x, 0, z, r, w, h, d, C.setHSL(rand(.04, .13), rand(.05, .4), rand(.62, .95))));
    const wood = a => inst(farTree, leafMat, a, (m, i, [x, z, k]) => put(m, i, x, 0, z, i, k, k * 1.1, k, C.setRGB(rand(.05, .1), rand(.12, .2), rand(.02, .045))));
    { const low = gable(1, 1, 1, .16); plain.house = mergeGeometries([skin(move(box(1, 1, 1), 0, .5, 0), 'wall'), ...low.slopes.map(g => skin(g, 'tile')), ...low.ends.map(g => skin(g, 'wall')), skin(move(box(.22, .3, .22), .1, 1.2, .1), 'tile', 0xb09a90)]); } const proto = { town: { near: [houses(list.town), wood(trees.town)], far: [inst(minster, stoneMat, spots, (m, i, [x, z, k, r]) => put(m, i, x, 0, z, r, k))] }, country: { near: [houses(list.country), wood(trees.country)], far: [] } };
    const quad = new THREE.PlaneGeometry(BLOCK, BLOCK).rotateX(-Math.PI / 2);
    const share = src => { const k = new THREE.InstancedMesh(src.geometry, src.material, src.count); k.instanceMatrix = src.instanceMatrix; k.instanceColor = src.instanceColor; k.boundingSphere = src.boundingSphere; return k; };
    for (let i = 0; i < NX * NZ; i++) {
      const slot = { g: new THREE.Group(), id: null };
      for (const type of ['town', 'country']) {
        const t = slot[type] = { all: new THREE.Group(), near: new THREE.Group() };
        t.all.add(new THREE.Mesh(quad, new THREE.MeshLambertMaterial({ map: maps[type] })), t.near, ...proto[type].far.map(share)); t.near.add(...proto[type].near.map(share)); slot.g.add(t.all);
      }
      plain.add(slot.g); slots.push(slot);
    }
    // the land beyond the blocks, and three rows of hills on the horizon
    const rest = new THREE.Mesh(new THREE.CircleGeometry(8200, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5d7349 })); rest.position.y = -3; plain.add(rest); plain.rest = rest;
    const hills = new THREE.Group(); plain.add(hills); plain.hills = hills;
    [[4300, 170, .5], [5600, 330, .3], [7000, 560, .16]].forEach(([r, h, k], n) => {
      const p = [], idx = [], N = 240;
      for (let i = 0; i <= N; i++) { const a = i / N * TAU, q = (noise(Math.cos(a) * 6 + 20 + n * 7, Math.sin(a) * 6 + 20) * .65 + noise(Math.cos(a) * 19 + 40, Math.sin(a) * 19 + 40 + n) * .25 + noise(Math.cos(a) * 55 + 70, Math.sin(a) * 55 + 70) * .1); p.push(Math.cos(a) * r, -30, Math.sin(a) * r, Math.cos(a) * r, h * Math.max(.08, q * 1.7 - .35), Math.sin(a) * r); if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx);
      hills.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: haze.clone().lerp(new THREE.Color(.1, .2, .16), k), fog: false, side: THREE.DoubleSide })));
    });
  }
  function movePlain(x, y, z) {
    plain.position.y = y; plain.rest.position.set(x, -3, z); plain.hills.position.set(x, 0, z);
    const I = Math.round(x / BLOCK) - (NX >> 1), J = Math.round(z / BLOCK) - NZ + 3, mod = (a, n) => ((a % n) + n) % n;
    for (let i = I; i < I + NX; i++) for (let j = J; j < J + NZ; j++) {
      const s = slots[mod(i, NX) * NZ + mod(j, NZ)], cxx = i * BLOCK, cz = j * BLOCK;
      if (s.id !== i + ',' + j) { s.id = i + ',' + j; s.g.position.set(cxx, 0, cz); s.g.rotation.y = Math.floor(hash(i, j) * 4) * Math.PI / 2; const town = hash(i + 9, j * 3) < (Math.abs(i) < 3 ? .8 : .4); s.town.all.visible = town; s.country.all.visible = !town; }
      s.town.near.visible = s.country.near.visible = Math.hypot(cxx - x, cz - z) < (low ? 1100 : 1900);
    }
  }

  // ---------- ridge surface: MapSynth turf, mud and rock blended by slope and by distance from the trail ----------
  const LEN = 80, ROWS = 81, POOL = 26, BACK = 2, TUFTS = low ? 5000 : 12000;
  const LEFT = [19, 16.5, 14, 12, 10.2, 8.6, 7, 5.6, 4.3, 3.1, 2, 1.1, .4], MID = [-1, -.8, -.6, -.4, -.22, -.1, 0, .1, .22, .4, .6, .8, 1], RIGHT = [1, 2.2, 3.6, 5.5, 8, 11, 14.5, 19, 24, 30, 37, 45, 54, 64, 76, 90, 106, 126, 152, 186, 230];
  const COLS = LEFT.length + 3 + MID.length + RIGHT.length;
  const ground = (s, x) => height(s, x) - 62 * bridge(s), offLine = (s, d) => Math.abs(Math.abs(d) - split(s)); // the hill falls away under a bridge; the trail parts around a boulder
  const trail = s => .75 + .75 * noise(s / 8, 21), wetness = s => smooth(noise(s / 13, 33) * 2.2 - .7);
  function columns(s) {
    const w = halfWidth(s), l = edgeLeft(s);
    return [...LEFT.map(e => -l - e), -l, -w - (l - w) * .66, -w - (l - w) * .33, ...MID.map(f => f * w), ...RIGHT.map(e => w + e)];
  }
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  groundMat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tTurf: { value: turf }, tTurfN: { value: turfN }, tMud: { value: mud }, tMudN: { value: mudN }, tRock: { value: rock }, tRockN: { value: rockN } });
    swap(s, [
      ['vertexShader', '#include <common>', '#include <common>\nattribute vec4 track;attribute float fork;varying vec4 vT;varying float vF;varying vec3 vP,vG;'],
      ['vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\nvT=track;vF=fork;vP=position;vG=normal;'],
      ['fragmentShader', '#include <common>', `#include <common>
      varying vec4 vT;varying float vF;varying vec3 vP,vG;uniform sampler2D tTurf,tTurfN,tMud,tMudN,tRock,tRockN;
      float gR,gW;vec3 gN;
      float h1(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n1(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}`],
      ['fragmentShader', '#include <color_fragment>', `
      vec3 G=normalize(vG);vec2 q=vP.xz;float dist=length(vViewPosition);
      // turf: two scales so the repeat does not show
      vec3 tA=texture2D(tTurf,q/2.4).rgb,tB=texture2D(tTurf,q.yx/13.7).rgb,tN=texture2D(tTurfN,q/2.4).rgb;
      float patchy=n1(q*.35)*.6+n1(q*1.3)*.4;
      vec3 c=vColor.rgb*mix(tA/vec3(.061,.091,.016),tB/vec3(.061,.091,.016),.4)*(.72+.55*patchy);
      vec3 slope=vec3((tN.xy*2.-1.)*1.1,0.);gR=.95;gW=0.;
      // mud: the ridden line, two wheel ruts, bare patches, puddles where the relief is low
      vec3 mN=texture2D(tMudN,q/2.4).rgb,mC=texture2D(tMud,q/2.4).rgb*mix(vec3(1.),texture2D(tMud,q.yx/9.1).rgb/vec3(.065,.042,.025),.5);
      float a=abs(abs(vT.x+.22*(n1(vec2(q.y*.22,3.))-.5)*2.)-vF),rag=(n1(q*3.1)-.5)*.55+(n1(q*9.)-.5)*.3;
      float line=1.-smoothstep(vT.y-.3,vT.y+.35,a+rag);
      float m=clamp(max(line,smoothstep(.5,.75,vT.w+rag*.35)),0.,1.);
      m=smoothstep(.3,.7,m+(mN.b-tN.b)*.25);
      float rut=line*exp(-pow((a-.27)/.12,2.));
      float tread=rut*(1.-smoothstep(5.,16.,dist))*step(.5,fract(q.y*9.+a*6.));
      float wet=vT.z*line+.25*vT.w;
      float pool=smoothstep(.45,.75,n1(vec2(q.x*.9,q.y*.38)+7.));
      gW=m*smoothstep(.0,.14,wet*(.35+.75*pool+.45*rut)-.62-mN.b*.3+(n1(q*2.7)-.5)*.3);
      mC*=mix(1.45,.75,clamp(wet+rut*.6,0.,1.))*(1.-.28*tread)*(.7+.5*mN.b);
      c=mix(c,mC,m);slope=mix(slope,vec3((mN.xy*2.-1.)*1.7,0.),m);gR=mix(gR,mix(.82,.42,clamp(wet+rut*.4,0.,1.)),m);
      c=mix(c,vec3(.085,.056,.034),gW);slope*=1.-gW;gR=mix(gR,.045,gW);
      // rock on anything steep
      float rk=smoothstep(.66,.46,G.y+(patchy-.5)*.22);
      if(rk>.001){
        vec2 ux=vec2(vP.z,vP.y)/8.5,uz=vec2(vP.x,vP.y)/8.5;float k=smoothstep(.35,.65,abs(G.x)/(abs(G.x)+abs(G.z)+1e-4));
        vec3 rC=mix(texture2D(tRock,uz).rgb,texture2D(tRock,ux).rgb,k),rL=mix(texture2D(tRock,uz*.23).rgb,texture2D(tRock,ux*.23).rgb,k);
        vec3 nx=texture2D(tRockN,ux).rgb,nz=texture2D(tRockN,uz).rgb;
        float l=dot(rC,vec3(.33))/.05*.55+dot(rL,vec3(.33))/.05*.45,band=n1(vec2(vP.y*.33+n1(q*.05)*4.,2.));
        vec3 stone=mix(vec3(.36,.3,.21),vec3(.5,.45,.36),band)*clamp(l,.25,1.7);
        stone=mix(stone,vColor.rgb*.8,smoothstep(.5,1.05,n1(vP.xz*.17+vP.y*.09)*.7+.35*n1(vec2(vP.z+vP.x,vP.y)*.6)+.15*patchy)*.75*(.4+.6*smoothstep(-.1,.4,G.y)));
        c=mix(c,stone,rk);gR=mix(gR,.9,rk);gW*=1.-rk;
        vec3 bump=mix(vec3(nz.x*2.-1.,0.,nz.y*2.-1.),vec3(0.,nx.x*2.-1.,nx.y*2.-1.),k)*1.3;slope=mix(slope,bump,rk);
      }
      gN=normalize(G+vec3(slope.x,slope.z,slope.y));if(gW>0.)gN=normalize(mix(gN,vec3(0.,1.,0.),gW*.6));
      diffuseColor.rgb=c;`],
      ['fragmentShader', '#include <roughnessmap_fragment>', 'float roughnessFactor=gR;'],
      ['fragmentShader', '#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);'],
    ]);
  };

  // ---------- plants ----------
  const keepNormal = ['fragmentShader', '#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;'];
  const tuftGeo = (() => { // seven curved blades, lit as if they were the ground
    const v = [], c = [];
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + .3, r = .03 + .024 * i, x = Math.cos(a) * r, z = Math.sin(a) * r, f = a * 1.7, dx = Math.cos(f) * .011, dz = Math.sin(f) * .011, h = .17 + .035 * ((i * 3) % 5), lean = .05 + .02 * (i % 4), ox = Math.sin(f) * lean, oz = -Math.cos(f) * lean;
      const A = [x - dx, -.03, z - dz], B = [x + dx, -.03, z + dz], D = [x + ox * .35 + dx * .8, h * .6, z + oz * .35 + dz * .8], F = [x + ox * .35 - dx * .8, h * .6, z + oz * .35 - dz * .8], T = [x + ox * 1.5, h, z + oz * 1.5], lo = [.42, .45, .4], mi = [.95, 1, .85], hi = [1.5, 1.25, 1.1];
      v.push(...A, ...B, ...D, ...A, ...D, ...F, ...F, ...D, ...T); c.push(...lo, ...lo, ...mi, ...lo, ...mi, ...mi, ...mi, ...mi, ...hi);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    return g.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  })();
  const sway = (s, amount, near, far) => { // wind, and a shrink with distance in place of a pop
    s.uniforms.time = time;
    swap(s, [['vertexShader', '#include <common>', '#include <common>\nuniform float time;'], ['vertexShader', '#include <begin_vertex>', `vec3 transformed=position;vec3 ip=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
      transformed*=1.-smoothstep(${near}.,${far}.,distance(ip,cameraPosition));float gust=sin(time*1.7+ip.x*.21+ip.z*.17)+.5*sin(time*4.3+ip.x*1.1+ip.z*.7);
      transformed.xz+=vec2(.8,.5)*gust*${amount}*max(0.,position.y)*max(0.,position.y);`], keepNormal]);
  };
  const tuftMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); tuftMat.onBeforeCompile = s => sway(s, '.9', 85, 150);
  const daisyGeo = mergeGeometries([rod([0, 0, 0], [.02, .2, 0], .004, .004, 0x4c6a22, 3), ...[0, 1, 2, 3, 4, 5].map(i => { const a = i * TAU / 6; return paint(new THREE.CircleGeometry(.017, 5).rotateX(-Math.PI / 2 + .25).translate(.02 + Math.cos(a) * .024, .205, Math.sin(a) * .024), 0xffffff); }), ball([.02, .212, 0], .016, 0xe0a818, 1, .5, 1, 6)]);
  const daisyMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }); daisyMat.onBeforeCompile = s => sway(s, '.8', 50, 90);
  const leafTex = canvasTex(256, (g, n) => { for (let i = 0; i < 150; i++) { const a = rand(0, 7), r = Math.sqrt(Math.random()) * n * .4, v = i / 150; g.save(); g.translate(n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r); g.rotate(rand(0, 7)); g.fillStyle = `rgb(${95 + v * 90 + rand(-15, 15) | 0},${125 + v * 100 + rand(-15, 15) | 0},${45 + v * 45 | 0})`; g.beginPath(); g.ellipse(0, 0, rand(12, 19), rand(5, 8), 0, 0, 7); g.fill(); g.strokeStyle = '#2c401a60'; g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke(); g.restore(); } });
  function canopy(lobes, cards, size) { // leaf cards spread over a few round lobes, shaded as one soft volume
    const out = [], mid = V(0, 0, 0); lobes.forEach(l => mid.add(V(l[0], l[1], l[2]))); mid.divideScalar(lobes.length);
    for (let i = 0; i < cards; i++) {
      const [x, y, z, r] = lobes[i % lobes.length], u = hash(i, 1) * 2 - 1, a = hash(i, 2) * TAU, k = Math.sqrt(1 - u * u), dir = V(Math.cos(a) * k, u, Math.sin(a) * k), p = V(x, y, z).addScaledVector(dir, r * (.72 + .3 * hash(i, 3)));
      const g = paint(move(new THREE.PlaneGeometry(size, size), p.x, p.y, p.z, hash(i, 4) * 6, hash(i, 5) * 6, hash(i, 6) * 6), 0xffffff, true), n = p.clone().sub(mid).normalize().lerp(dir, .5).add(V(0, .25, 0)).normalize(), shade = .42 + .58 * smooth((p.y - mid.y) / (r * 3) + .55);
      for (let j = 0; j < 6; j++) { g.attributes.normal.setXYZ(j, n.x, n.y, n.z); g.attributes.color.setXYZ(j, shade, shade, shade); } out.push(g);
    }
    return mergeGeometries(out);
  }
  const treeGeo = canopy([[0, 5.4, 0, 1.9], [1.5, 4.5, .4, 1.5], [-1.4, 4.3, .6, 1.5], [.2, 4.1, -1.4, 1.5], [.1, 3.6, 1.4, 1.3], [-.3, 6.7, -.2, 1.2]], low ? 90 : 170, 1.5), bushGeo = canopy([[0, .7, 0, .7], [.7, .5, .3, .5], [-.6, .5, -.2, .55]], 44, .75);
  const trunkGeo = (() => { const tube = (a, b, r1, r2) => { a = V(...a); b = V(...b); const d = b.clone().sub(a); return paint(new THREE.CylinderGeometry(r2, r1, d.length(), 9, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), 0xffffff, true); }; return mergeGeometries([tube([0, -.6, 0], [.1, 2.8, 0], .3, .19), tube([.1, 2.7, 0], [0, 5.6, 0], .19, .06), tube([.08, 2.5, 0], [1.4, 4.4, .4], .12, .04), tube([.08, 2.7, 0], [-1.3, 4.3, .5], .12, .04), tube([.08, 2.9, 0], [.2, 4.2, -1.3], .1, .04)]); })();
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, vertexColors: true, alphaTest: .45, side: THREE.DoubleSide, roughness: .85 }); leafMat.onBeforeCompile = s => sway(s, '.006', 1500, 1900);
  const trunkMat = mat({ map: bark, roughness: 1 });
  const rockGeo = (() => { const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = .72 + .5 * noise(x * 1.7 + 9, y * 1.7 + z * 1.3 + 9); p.setXYZ(i, x * k, y * k * .62, z * k * .85); } g.computeVertexNormals(); return paint(g, 0xb8a888); })();

  // ---------- crowd: shirts vary per instance, skin, hair and trousers from a hash of where they stand ----------
  const SKIN = 0, SHIRT = 1, LEGS = 2, HAIR = 3;
  function person(arms) {
    const parts = [], add = (g, kind, wave = 0) => { const n = g.attributes.position.count; g.setAttribute('kind', new THREE.Float32BufferAttribute(Array.from({ length: n * 2 }, (_, i) => i % 2 ? wave : kind), 2)); parts.push(g); }, R = (a, b, r1, r2) => rod(a, b, r1, r2, 0xffffff, 7), B = (p, r, ...s) => ball(p, r, 0xffffff, ...(s.length ? s : [1, 1, 1]), 9);
    for (const k of [-1, 1]) { add(R([k * .1, .04, 0], [k * .1, .48, .02], .055, .07), LEGS); add(R([k * .1, .46, .02], [k * .09, .92, 0], .07, .095), LEGS); add(B([k * .1, .04, .05], .07, .8, .6, 1.5), HAIR); }
    add(R([0, .88, 0], [0, 1.2, 0], .15, .16), SHIRT); add(R([0, 1.2, 0], [0, 1.45, 0], .165, .13), SHIRT); add(B([0, 1.43, 0], .16, 1.25, .5, .75), SHIRT);
    add(R([0, 1.45, 0], [0, 1.56, .01], .05, .05), SKIN); add(B([0, 1.65, .015], .105, .9, 1.15, 1), SKIN); add(B([0, 1.69, -.02], .112, .95, 1, 1), HAIR);
    arms.forEach(([ex, ey, ez, hx, hy, hz], i) => { const k = i ? 1 : -1; add(R([k * .19, 1.42, 0], [k * ex, ey, ez], .055, .045), SHIRT, .4); add(R([k * ex, ey, ez], [k * hx, hy, hz], .042, .034), SKIN, 1); add(B([k * hx, hy, hz], .045), SKIN, 1); });
    return mergeGeometries(parts);
  }
  const UP = [.34, 1.66, .06, .3, 1.96, .1], WIDE = [.42, 1.58, .05, .56, 1.86, .08], CLAP = [.28, 1.2, .16, .06, 1.36, .34], DOWN = [.27, 1.15, .02, .25, .9, .1];
  const fanGeos = [person([UP, UP]), person([WIDE, WIDE]), person([CLAP, CLAP]), person([DOWN, UP])];
  const fanMat = mat({ roughness: .9 });
  fanMat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { time, lively });
    swap(s, [['vertexShader', '#include <common>', '#include <common>\nuniform float time,lively;attribute vec2 kind;'],
      ['vertexShader', '#include <color_vertex>', `#include <color_vertex>
      float id=fract(sin(dot(instanceMatrix[3].xz,vec2(12.9898,78.233)))*43758.5453),id2=fract(id*17.3);
      if(kind.x<.5)vColor.rgb=mix(vec3(.6,.34,.22),vec3(.2,.1,.06),smoothstep(.55,1.,id2));
      else if(kind.x>2.5)vColor.rgb=mix(vec3(.03,.02,.015),vec3(.3,.17,.06),step(.6,id2));
      else if(kind.x>1.5)vColor.rgb=id<.4?vec3(.03,.05,.11):id<.7?vec3(.05):vec3(.25,.2,.13);`],
      ['vertexShader', '#include <begin_vertex>', `vec3 transformed=position;float beat=time*(5.+2.*id)+id*20.;
      transformed.x+=kind.y*sin(beat*1.3)*.13*lively;transformed.z+=kind.y*cos(beat)*.05*lively;transformed.y+=abs(sin(beat))*.2*step(.3,id2)*lively;`]]);
  };
  const flagGeo = (() => { const cloth = paint(new THREE.PlaneGeometry(1.15, .72, 10, 4).translate(.6, 2.75, 0), 0xffffff); return mergeGeometries([rod([0, .9, 0], [0, 3.15, 0], .018, .014, 0x8a6a45, 6), cloth]); })();
  const flagMat = mat({ side: THREE.DoubleSide, roughness: .9 });
  flagMat.onBeforeCompile = s => { Object.assign(s.uniforms, { time, lively }); swap(s, [['vertexShader', '#include <common>', '#include <common>\nuniform float time,lively;'], ['vertexShader', '#include <begin_vertex>', 'vec3 transformed=position;float fly=time*7.+instanceMatrix[3].z;transformed.z+=sin(fly-position.x*5.)*.16*position.x*lively;transformed.x+=sin(time*2.+instanceMatrix[3].z)*.12*position.y*lively;']]); };
  const fenceGeo = mergeGeometries([rod([0, -.3, 1], [0, 1.05, 1], .028, .024, 0x9a8f7c, 6), rod([0, 1, 1], [0, .95, 0], .008, .008, 0xe8e8e8, 4), rod([0, .95, 0], [0, 1, -1], .008, .008, 0xe8e8e8, 4), rod([0, .5, 1], [0, .5, -1], .008, .008, 0xe8e8e8, 4), ...[-.8, -.4, 0, .4, .8].map((z, i) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, .97, z - .13, 0, .97, z + .13, .02, .7, z], 3)); g.computeVertexNormals(); return paint(g, [0xd8202c, 0xf4f4f0, 0x1f63b8, 0xf2c230, 0xf4f4f0][i]); })]);
  const fenceMat = mat({ side: THREE.DoubleSide });

  // ---------- chunks ----------
  const N_TREE = 30, N_BUSH = 34, N_ROCK = 22, N_DAISY = 1100, N_FAN = 26, N_FENCE = 44, chunks = [];
  for (let i = 0; i < POOL; i++) {
    const g = new THREE.BufferGeometry(), idx = [];
    for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['track', 4], ['fork', 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(ROWS * COLS * n), n));
    for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) { const a = r * COLS + c, b = a + COLS; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    g.setIndex(idx);
    const I = (geo, m, n) => new THREE.InstancedMesh(geo, m, n);
    const ch = { i: null, land: new THREE.Mesh(g, groundMat), tufts: I(tuftGeo, tuftMat, TUFTS), daisies: I(daisyGeo, daisyMat, N_DAISY), trees: I(treeGeo, leafMat, N_TREE), trunks: I(trunkGeo, trunkMat, N_TREE), bushes: I(bushGeo, leafMat, N_BUSH), rocks: I(rockGeo, mat({ roughness: .95 }), N_ROCK), fans: fanGeos.map(f => I(f, fanMat, N_FAN)), flags: I(flagGeo, flagMat, 9), fence: I(fenceGeo, fenceMat, N_FENCE) };
    ch.props = [ch.trees, ch.trunks, ch.bushes, ch.rocks]; ch.party = [...ch.fans, ch.flags, ch.fence];
    ch.land.castShadow = ch.land.receiveShadow = ch.tufts.receiveShadow = ch.daisies.receiveShadow = true;
    for (const m of [...ch.props, ...ch.party]) m.castShadow = m.receiveShadow = true;
    for (const m of [ch.tufts, ch.daisies, ...ch.props, ...ch.party]) { m.frustumCulled = false; scene.add(m); }
    scene.add(ch.land); chunks.push(ch);
  }
  const tone = (s, x, out) => { const n = noise(x / 11 + 50, s / 13), m = noise(x / 2.3, s / 2.9), dry = smooth(noise(x / 31 + 7, s / 27) * 3 - 1.6); return out.setRGB(.078 + .085 * n + .035 * m + .06 * dry, .15 + .095 * n + .05 * m + .02 * dry, .02 + .018 * n); };
  const grid = new Float32Array((ROWS + 2) * COLS * 3);
  function build(ch, i) {
    ch.i = i; ch.next = 0; const g = ch.land.geometry, { position: P, normal: N, color: K, track: T, fork: F } = g.attributes;
    for (let r = -1; r <= ROWS; r++) { // one spare row each side, so normals match across chunks
      const s = i * LEN + r, mid = cx(s), b = base(s);
      columns(s).forEach((d, c) => {
        const x = mid + d, y = c === COLS - 1 ? b - 330 : ground(s, x), deep = c < LEFT.length ? Math.min(1, LEFT[c] / 3) : 0, o = ((r + 1) * COLS + c) * 3;
        grid[o] = x + deep * ((noise(s / 11, y / 17) - .5) * 7 + (noise(s / 3.1, y / 5) - .5) * 2.4); grid[o + 1] = y; grid[o + 2] = -s;
      });
    }
    let v = 0;
    for (let r = 0; r < ROWS; r++) {
      const s = i * LEN + r, w = halfWidth(s), pw = trail(s), wet = wetness(s), ds = columns(s);
      for (let c = 0; c < COLS; c++, v++) {
        const o = ((r + 1) * COLS + c) * 3, l = c ? o - 3 : o, q = c < COLS - 1 ? o + 3 : o, f = o + COLS * 3, k = o - COLS * 3;
        const ax = grid[q] - grid[l], ay = grid[q + 1] - grid[l + 1], az = grid[q + 2] - grid[l + 2], bx = grid[f] - grid[k], by = grid[f + 1] - grid[k + 1], bz = grid[f + 2] - grid[k + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const n = Math.hypot(nx, ny, nz) || 1;
        P.setXYZ(v, grid[o], grid[o + 1], grid[o + 2]); N.setXYZ(v, nx / n, ny / n, nz / n);
        tone(s, grid[o], C).toArray(K.array, v * 3);
        const d = ds[c]; F.setX(v, split(s)); T.setXYZW(v, d, pw, wet, Math.abs(d) < w ? smooth(noise(grid[o] / 3 + 9, s / 6) * 4 - 2.6) : .45 * smooth(noise(grid[o] / 5 + 9, s / 7) * 4 - 2.6));
      }
    }
    for (const a of [P, N, K, T, F]) a.needsUpdate = true;
    g.computeBoundingSphere();
    const R = (n, k) => hash(i * 17.3 + n, k), crowd = s => shelf(s) > .03;
    for (let n = 0; n < N_TREE; n++) { // groves: noise decides where they gather
      let s = (i + R(n, 20)) * LEN, w = halfWidth(s), d = w + 11 + R(n, 21) ** 1.4 * 95, x = cx(s) + d, k = .75 + R(n, 22) * .75; if (Math.abs(ground(s, x + 1.5) - ground(s, x - 1.5)) > 4.2 || Math.abs(ground(s + 1.5, x) - ground(s - 1.5, x)) > 4.2 || noise(s / 26, d / 24 + 60) < .47 || crowd(s) && d < w + 22) k = 0;
      const y = ground(s, x) - .2; put(ch.trees, n, x, y, -s, R(n, 23) * 6, k, k * (.9 + .3 * R(n, 24)), k, C.setRGB(.42 + .3 * R(n, 25), .5 + .25 * R(n, 26), .3)); put(ch.trunks, n, x, y, -s, R(n, 23) * 6, k);
    }
    for (let n = 0; n < N_BUSH; n++) {
      const s = (i + R(n, 1)) * LEN, w = halfWidth(s), left = n % 3 === 0, d = left ? -edgeLeft(s) - .2 - R(n, 2) * 1.3 : w + 4.5 + R(n, 2) * 40, x = cx(s) + d, k = crowd(s) && d < w + 14 ? 0 : left ? .5 + R(n, 3) * .7 : .6 + R(n, 3) * 1.3;
      put(ch.bushes, n, x, ground(s, x) - .15, -s, R(n, 4) * 6, k, k, k, C.setRGB(.4 + .3 * R(n, 5), .52 + .25 * R(n, 9), .28));
    }
    for (let n = 0; n < N_ROCK; n++) { const s = (i + R(n, 6)) * LEN, w = halfWidth(s), x = cx(s) + (n % 3 ? w + 1.2 + R(n, 7) * 18 : -edgeLeft(s) + .2 - R(n, 7)), k = .15 + R(n, 8) ** 2 * .9; put(ch.rocks, n, x, ground(s, x) - k * .1, -s, R(n, 9) * 6, k); }
    // spectators line both sides of every kicker, behind bunting
    const count = [0, 0, 0, 0]; let flags = 0, posts = 0;
    for (let k = 0; lipAt(k) - 80 < (i + 1) * LEN; k++) {
      for (let n = 0; n < 84; n++) {
        const s = lipAt(k) - 68 + hash(n, k + 30) * 44, left = n % 5 < 3, f = n % 4, w = halfWidth(s), e = hash(n, k + 31), d = left ? -w - 2.6 - e * e * 5.5 : w + 3.8 + e * 4;
        if (s < i * LEN || s >= (i + 1) * LEN) continue;
        const x = cx(s) + d, y = ground(s, x), ry = (left ? 1 : -1) * (.9 + (hash(n, 32) - .5) * .9), z = .9 + hash(n, 33) * .2; C.set([0xf2f2f2, 0xd8202c, 0x2f77cc, 0xf0a8bf, 0xf2c637, 0x2a9a63, 0xf07a26, 0x8f3fa8][Math.floor(hash(n, 34) * 8)]);
        if (count[f] < N_FAN) put(ch.fans[f], count[f]++, x, y, -s, ry, z, z, z, C);
        if (n % 9 === 0 && flags < 9) put(ch.flags, flags++, x + .25, y, -s, left ? .3 : Math.PI - .3, 1, 1, 1, C);
      }
      for (let u = -70; u < -22; u += 2) { const s = lipAt(k) + u; if (s < i * LEN || s >= (i + 1) * LEN) continue; for (const d of [-halfWidth(s) - 1.7, halfWidth(s) + 3]) if (posts < N_FENCE) { const x = cx(s) + d, x2 = cx(s + 1) + d; put(ch.fence, posts++, x, ground(s, x), -s, -tangent(s), 1, 1, 1, null, Math.atan(ground(s + 1, x2) - ground(s - 1, cx(s - 1) + d)) * .5); } }
    }
    ch.fans.forEach((m, f) => m.count = count[f]); ch.flags.count = flags; ch.fence.count = posts;
    for (const m of [...ch.props, ...ch.party]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  function dress(ch, n) { // grass is needed only close up, and is laid a little per frame
    const i = ch.i, end = Math.min(TUFTS, ch.next + n);
    for (let k = ch.next; k < end; k++) {
      const s = (i + Math.random()) * LEN, w = halfWidth(s), d = Math.random() < .7 ? rand(-edgeLeft(s) - .3, w + 1) : w + Math.random() ** 2 * 26, x = cx(s) + d, onTrail = offLine(s, d) < trail(s) + rand(-.25, .3);
      const z = onTrail ? 0 : rand(.7, 1.5) * (.75 + .6 * noise(x / 2.1, s / 2.4)); tone(s, x, C).multiplyScalar(rand(.95, 1.5));
      put(ch.tufts, k, x, z ? ground(s, x) : 0, -s, Math.random() * TAU, z, z * rand(.8, 1.3), z, C);
    }
    if (!ch.next) {
      for (let k = 0; k < N_DAISY; k++) { const s = (i + Math.random()) * LEN, w = halfWidth(s), d = rand(-edgeLeft(s), w + 14), x = cx(s) + d, z = offLine(s, d) < trail(s) + .3 || noise(x / 4, s / 5 + 80) < .5 ? 0 : rand(.55, 1); put(ch.daisies, k, x, z ? ground(s, x) : 0, -s, Math.random() * TAU, z, z, z, k % 6 ? C.setRGB(1, 1, .95) : C.setRGB(1, .8, .15)); }
      ch.daisies.instanceMatrix.needsUpdate = ch.daisies.instanceColor.needsUpdate = true;
    }
    ch.next = end; ch.tufts.count = end; ch.tufts.instanceMatrix.needsUpdate = ch.tufts.instanceColor.needsUpdate = true;
  }
  function stream(s, all) {
    const first = Math.floor(s / LEN) - BACK; let work = all ? 1e9 : 1;
    for (let i = first; i < first + POOL && work > 0; i++) { const ch = chunks[((i % POOL) + POOL) % POOL]; if (ch.i !== i) { build(ch, i); work--; } }
    for (const ch of chunks) {
      const near = ch.i * LEN - s, close = near < 260 && near > -LEN - 40;
      if (close && ch.next < TUFTS && work > 0) { dress(ch, all ? TUFTS : 900); work--; }
      ch.tufts.visible = ch.daisies.visible = near < 150 && near > -LEN - 40 && ch.next > 0;
      for (const m of ch.props) m.visible = near < 1000 && near > -LEN - 60;
      for (const m of ch.party) m.visible = m.count > 0 && near < 500 && near > -LEN - 30;
    }
  }

  // ---------- landmarks along the course ----------
  const land = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; scene.add(o); return o; };
  const place = (g, s, d = 0, dy = 0, ry = 0) => move(g, cx(s) + d, height(s, cx(s) + d) + dy, -s, 0, ry - tangent(s), 0);
  {
    const wood = [], stone = [], WOOD = [0x75675a, 0x695b4d, 0x7f7163, 0x5f5246];
    for (const k of BRIDGES) { // plank deck, rope rails, stone piers down to the valley
      const from = lipAt(k) + 110, to = lipAt(k) + 220, rail = (s, d, h) => { const x = cx(s) + d; return [x, height(s, cx(s)) + h, -s]; };
      for (let s = from, n = 0; s < to; s += .3, n++) wood.push(move(paint(box(7.2 + .3 * hash(n, 1), .12, .27), WOOD[Math.floor(hash(n, 3) * 4)]), cx(s), height(s, cx(s)) - .07 + .03 * hash(n, 2), -s, Math.atan(height(s + .5, cx(s + .5)) - height(s - .5, cx(s - .5))), -tangent(s)));
      for (const d of [-3.5, 3.5]) for (let s = from; s < to - 1; s += 5) { wood.push(rod(rail(s, d, -.6), rail(s, d, 1.25), .08, .07, 0x5e4630, 7)); for (const h of [.6, 1.15]) for (let j = 0; j < 4; j++) { const sag = q => h - .16 * Math.sin(Math.PI * q); wood.push(rod(rail(s + j * 1.25, d, sag(j / 4)), rail(s + j * 1.25 + 1.25, d, sag(j / 4 + .25)), .022, .022, 0xcbbb98, 5)); } }
      for (const d of [-2.4, 2.4]) for (let s = from; s < to; s += 5) wood.push(rod(rail(s, d, -.35), rail(s + 5, d, -.35), .16, .16, 0x5a432e, 6));
      for (let s = from + 12; s < to; s += 28) for (const [w, h, y] of [[6, 1.2, -1.1], [3.6, 150, -76]]) stone.push(skin(place(box(w, h, 3.4), s, 0, y), 'stone'));
    }
    for (const s of LOGS) { const y = .16; wood.push(place(rod([-2.7, y, 0], [2.7, y, 0], .19, .17, 0x6a4c30, 10), s)); for (const x of [-2.3, -1.15, 0, 1.15, 2.3]) wood.push(place(rod([x - .16, y, 0], [x + .16, y, 0], .197, .197, x % 2.3 ? 0xf2efe6 : 0xd8202c, 10), s)); for (const x of [-2.75, 2.75]) wood.push(place(rod([x, -.2, 0], [x, .75, 0], .06, .05, 0x5e4630, 6), s)); }
    land(mergeGeometries(wood), mat({ roughness: .9 }));

    // clock tower: the trail runs under its arch
    const w = halfWidth(TOWER) + 2.2, P = (g, r, x, y, z = 0, ...o) => stone.push(skin(place(move(g, x, y, z, ...o), TOWER), r));
    for (const x of [-1, 1]) { P(box(4.4, 26, 7), 'stone', x * w, 1, 0); P(box(5.2, .8, 7.8), 'stone', x * w, 10, 0); P(box(3, 9, 3), 'stone', x * w, 25.5, 0); P(new THREE.ConeGeometry(2.6, 7, 4).rotateY(Math.PI / 4), 'slate', x * w, 33.4, 0); }
    for (let i = 0; i < 13; i++) { const a = (i + .5) / 13 * Math.PI, q = w - 1; P(box(2.6, 2.7, 7.2), 'stone', Math.cos(a) * q, 9 + Math.sin(a) * q * .8, 0, 0, 0, a); }
    P(box(w * 2 + 4, 4, 6.6), 'stone', 0, 9 + w * .8 + 2.2, 0); const top = 9 + w * .8 + 4;
    P(box(10, 24, 8.4), 'stone', 0, top + 12, 0); P(box(11.4, 1, 9.8), 'stone', 0, top + 24, 0); P(new THREE.ConeGeometry(7.6, 20, 4).rotateY(Math.PI / 4), 'slate', 0, top + 34, 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) P(new THREE.ConeGeometry(1, 6, 6), 'slate', x * 4.9, top + 27, z * 4.1);
    land(mergeGeometries(stone), stoneMat);
    const face = canvasTex(256, (g, n) => { g.fillStyle = '#2a2118'; g.fillRect(0, 0, n, n); g.translate(128, 128); g.fillStyle = '#f3ead2'; g.beginPath(); g.arc(0, 0, 116, 0, 7); g.fill(); g.fillStyle = '#1c1f2a'; for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * TAU / 12); g.fillRect(-5, -108, 10, i % 3 ? 18 : 30); g.restore(); } g.lineCap = 'round'; g.strokeStyle = '#1c1f2a'; for (const [a, l, q] of [[-1.05, 58, 11], [.95, 88, 7]]) { g.lineWidth = q; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(a) * l, -Math.cos(a) * l); g.stroke(); } });
    land(place(new THREE.CircleGeometry(3.9, 40).translate(0, top + 15, 4.3), TOWER), new THREE.MeshStandardMaterial({ map: face, roughness: .6 }));

    // boulders that split the trail
    const lump = new THREE.IcosahedronGeometry(1, 4), q = lump.attributes.position; for (let i = 0; i < q.count; i++) { const [x, y, z] = [q.getX(i), q.getY(i), q.getZ(i)], k = .75 + .45 * noise(x * 1.4 + 5, y * 1.6 + z * 1.2 + 5) + .1 * noise(x * 5 + 9, z * 5 + y * 4 + 9); q.setXYZ(i, x * k, y * k, z * k); } lump.computeVertexNormals();
    land(mergeGeometries(FORKS.map((s, i) => place(paint(lump.clone().scale(1.35, 2 + i * .5, 1.45), 0xffffff, true), s, 0, .75, i * 2))), new THREE.MeshStandardMaterial({ map: rock, color: new THREE.Color(4.6, 6.6, 9.6), roughness: .95 }));

    // finish arch
    const wide = halfWidth(FINISH) + 1, flagTex = canvasTex(1024, (g, n) => { g.scale(1, 8); g.fillStyle = '#d8202c'; g.fillRect(0, 0, n, 128); for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 32, j * 32, 32, 32); g.fillRect(n - 192 + i * 32, j * 32, 32, 32); } g.fillStyle = '#fff'; g.font = '900 92px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('終點', n / 2, 68); });
    land(place(box(wide * 2, wide * .25, .3).translate(0, 6.4, 0), FINISH), new THREE.MeshStandardMaterial({ map: flagTex, roughness: .8 }));
    land(mergeGeometries([-1, 1].map(k => place(rod([k * wide, -1, 0], [k * wide, 7.8, 0], .22, .18, 0x23262c), FINISH))), mat());

    // sheep on the high pastures
    const sheep = mergeGeometries([ball([0, .62, 0], .36, 0xe9e2d2, .85, .85, 1.35, 10), ball([0, .8, .32], .2, 0xe9e2d2, 1, 1, 1, 8), ball([0, .78, .56], .12, 0x2a2522, .8, 1, 1.4, 8), ...[-1, 1].flatMap(x => [-1, 1].map(z => rod([x * .16, 0, z * .28], [x * .16, .4, z * .28], .035, .04, 0x2a2522, 5)))]);
    const flock = new THREE.InstancedMesh(sheep, mat({ roughness: 1 }), 60); flock.castShadow = true;
    for (let i = 0; i < 60; i++) { const s = [480, 700, 740, 1320, 1950][i % 5] + rand(-28, 28), d = halfWidth(s) + rand(3, 24), x = cx(s) + d; put(flock, i, x, ground(s, x), -s, rand(0, TAU), rand(.8, 1.15)); } scene.add(flock); flock.frustumCulled = false;
  }

  // ---------- the folded city: streets that leave the plain, arch over the ridge and come down the other side ----------
  {
    const dir = V(0, 0, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), street = new THREE.MeshLambertMaterial({ color: 0x8b8274, side: THREE.DoubleSide });
    const stand = (m, i, x, y, z, up, yaw, sx, sy, sz, tint) => { q1.setFromUnitVectors(Y, up).multiply(q2.setFromAxisAngle(Y, yaw)); m.setMatrixAt(i, M.compose(P0.set(x, y, z), q1, S0.set(sx, sy, sz))); if (tint) m.setColorAt(i, tint); };
    const arch = (R, rows, step) => { // houses on both faces of one half ring
      const list = []; for (let a = step / R / 2; a < Math.PI; a += step / R) for (let r = 0; r < rows; r++) for (const side of [-1, 1]) if (hash(a * 90 + side, r) > .06) list.push([a, (r - (rows - 1) / 2) * 13 + (r % 2 ? -1.6 : 1.6), side]);
      const m = new THREE.InstancedMesh(plain.house, stoneMat, list.length);
      list.forEach(([a, z, side], i) => { const c = Math.cos(a), s = Math.sin(a), k = R + side * 4; stand(m, i, c * k, s * k, z, dir.set(c * side, s * side, 0), 0, rand(12, 13.4), (side < 0 ? 12 + 16 * noise(a * 9, z / 20) : 11) + rand(0, 7), 11.4, C.setHSL(rand(.04, .13), rand(.05, .35), rand(.55, .95))); });
      m.computeBoundingSphere();
      const wide = rows * 13 + 6, slab = mergeGeometries([new THREE.CylinderGeometry(R + 4, R + 4, wide, 72, 1, true, 0, Math.PI), new THREE.CylinderGeometry(R - 4, R - 4, wide, 72, 1, true, 0, Math.PI)].map(g => g.rotateX(Math.PI / 2).rotateZ(-Math.PI / 2 + Math.PI)).concat([-1, 1].map(k => new THREE.RingGeometry(R - 4, R + 4, 72, 1, 0, Math.PI).translate(0, 0, k * wide / 2))));
      const spires = new THREE.InstancedMesh(minster, stoneMat, 3); [.33, .52, .7].forEach((f, i) => { const a = f * Math.PI, c = Math.cos(a), s = Math.sin(a); stand(spires, i, c * (R - 4), s * (R - 4), 0, dir.set(-c, -s, 0), 1.57, .42, .5, .42); }); spires.computeBoundingSphere();
      return [m, new THREE.Mesh(slab, street), spires];
    };
    const kinds = [arch(345, low ? 3 : 6, 11.6), arch(450, low ? 4 : 8, 11.6)];
    for (const [s, kind, yaw] of [[520, 1, -.5], [900, 0, .35], [1130, 1, -.15], [1585, 0, .1], [1665, 1, .6], [1745, 0, -.25], [1830, 1, .2]]) {
      const g = new THREE.Group(); g.position.set(cx(s), 0, -s); g.rotation.y = yaw - tangent(s);
      for (const o of kinds[kind]) { const c = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, o.material, o.count) : o.clone(); if (o.isInstancedMesh) { c.instanceMatrix = o.instanceMatrix; c.instanceColor = o.instanceColor; c.boundingSphere = o.boundingSphere; } g.add(c); }
      plain.add(g);
    }
    // beyond the finish the whole plain rolls up and over
    const R = 950, blocks = new THREE.InstancedMesh(plain.house, stoneMat, low ? 700 : 1700), strip = new THREE.PlaneGeometry(760, 1, 1, 80), fold = new THREE.Group();
    for (let i = 0, a = strip.attributes.position; i < a.count; i++) { const t = (a.getY(i) + .5) * 2.7; a.setXYZ(i, a.getX(i), -Math.cos(t) * R, -Math.sin(t) * R); } strip.computeVertexNormals();
    for (let i = 0; i < blocks.count; i++) { const a = .05 + 2.6 * Math.sqrt(i / blocks.count + .0001) ** 1.3, c = Math.cos(a), s = Math.sin(a), x = (Math.round(hash(i, 60) * 18) - 9) * 40; stand(blocks, i, x, -c * R, -s * R, dir.set(0, c, s), 0, rand(24, 34), rand(30, 110) * (hash(i, 61) > .93 ? 2 : 1), rand(24, 34), C.setHSL(rand(.05, .12), rand(.05, .3), rand(.5, .85))); }
    blocks.computeBoundingSphere(); fold.add(blocks, new THREE.Mesh(strip, street)); fold.position.set(cx(FINISH), R, -FINISH - 560); plain.add(fold);
  }

  // ---------- paragliders ----------
  const wing = (() => { const p = []; for (let i = 0; i < 14; i++) { const a = (i + .5) / 14 * 2 - 1, x = Math.sin(a) * 4.6, y = Math.cos(a) * 4.6 + 1.4; p.push(at(box(.72, .16, 1.9 - Math.abs(a) * .7), [0xf2c230, 0xe8501e, 0xd8202c][Math.min(2, Math.abs(i - 6.5) / 2.4 | 0)], x, y, 0, 0, 0, -a)); if (i % 3 === 0) p.push(rod([x, y, 0], [0, .6, 0], .008, .008, 0xdddddd, 3)); } p.push(rod([0, -.2, 0], [0, .5, 0], .2, .17, 0x1f63b8, 8), ball([0, .75, 0], .15, 0xf2f2f2), rod([0, -.2, 0], [0, -.35, .8], .13, .08, 0x22252c, 7)); return mergeGeometries(p); })();
  const gliders = [[430, 46, 40], [760, -60, 26], [1130, 60, 34], [1700, -52, 30]].map(([s, d, h]) => { const m = new THREE.Mesh(wing, mat({ roughness: .7, side: THREE.DoubleSide })); scene.add(m); return { m, x: cx(s) + d, y: base(s) + h, z: -s }; });

  // ---------- mud thrown up by the wheels ahead ----------
  const CLODS = 90, clods = new THREE.InstancedMesh(paint(new THREE.IcosahedronGeometry(.03, 0), 0x3a2718), mat({ roughness: .5 }), CLODS), fly = Array.from({ length: CLODS }, () => ({ p: V(0, -1e4, 0), v: V(0, 0, 0), k: 1 }));
  clods.frustumCulled = false; scene.add(clods); let turn = 0;
  function spray(b, dt) {
    const onMud = !b.air && bridge(b.s) < .5 && offLine(b.s, b.x - cx(b.s)) < trail(b.s) + .2, n = onMud ? Math.floor(dt * b.v * (1 + 5 * wetness(b.s)) + Math.random()) : 0;
    for (let k = 0; k < n; k++) { const c = fly[turn = (turn + 1) % CLODS]; c.p.set(b.x + rand(-.05, .05), b.y + .15, -b.s + .6); c.v.set(rand(-1.1, 1.1) + b.v * Math.sin(b.a) * .55, rand(1.5, 4.5) + b.vy * .6, -b.v * .55); c.k = rand(.4, 1.7); }
    fly.forEach((c, i) => { c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); put(clods, i, c.p.x, c.p.y, c.p.z, i, c.k); }); clods.instanceMatrix.needsUpdate = true;
  }

  return {
    kit: { paint, at, rod, ball, box, mat }, stream, spray,
    muddy: p => bridge(p.s) < .5 && offLine(p.s, p.x - cx(p.s)) < trail(p.s) ? wetness(p.s) : 0,
    cheer: s => { const k = Math.max(0, Math.round((s - lipAt(0) + 45) / (lipAt(1) - lipAt(0)))), d = (s - lipAt(k) + 45) / 38; return Math.exp(-d * d); },
    update(cam, plainY, t, calm) { time.value = calm ? 0 : t; lively.value = calm ? 0 : 1; sky.position.copy(cam.position); gliders.forEach((g, i) => { const a = t * .22 + i * 2; g.m.position.set(g.x + Math.cos(a) * 26, g.y + Math.sin(a * 1.7) * 4, g.z + Math.sin(a) * 26); g.m.rotation.set(0, -a, .25); }); movePlain(cam.position.x, plainY, cam.position.z); },
  };
}

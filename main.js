(() => {
const canvas = document.getElementById('galaxy');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2000);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- orbit camera (drag / wheel / touch / pinch) ----------
const cam = { yaw: 0.4, pitch: 0.75, dist: 9, ty: 0.4, tp: 0.75, td: 9, ayaw: 0 };
let drag = false, lx = 0, ly = 0, pinch = 0, paused = false;
canvas.addEventListener('pointerdown', e => { drag = true; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => drag = false);
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  cam.ty -= (e.clientX - lx) * 0.005;
  cam.tp = Math.max(-1.45, Math.min(1.45, cam.tp + (e.clientY - ly) * 0.005));
  lx = e.clientX; ly = e.clientY;
});
canvas.addEventListener('wheel', e => { e.preventDefault(); cam.td = Math.max(2.5, Math.min(30, cam.td * (1 + e.deltaY * 0.001))); }, { passive: false });
canvas.addEventListener('touchmove', e => {
  if (e.touches.length === 2) {
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if (pinch) cam.td = Math.max(2.5, Math.min(30, cam.td * pinch / d));
    pinch = d;
  }
}, { passive: true });
canvas.addEventListener('touchend', () => pinch = 0);
addEventListener('keydown', e => { if (e.code === 'Space') { paused = !paused; e.preventDefault(); } });

// ---------- shared GLSL ----------
const softDisc = `
  float d = length(gl_PointCoord - .5);
  float core = smoothstep(.5, .0, d);
  float a = pow(core, 2.2) + .55 * pow(core, 9.);
`;

// ---------- galaxy particles ----------
const P = { count: 140000, radius: 5.2, arms: 4, twist: 1.6, spin: 0.6, thick: 0.35 };
const inner = new THREE.Color('#ffd9a0'), mid = new THREE.Color('#ff7ac8'), outer = new THREE.Color('#4a7dff');
let galaxy = null;

const galaxyMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uSpin: { value: P.spin }, uSize: { value: 38 * renderer.getPixelRatio() } },
  vertexShader: `
    attribute float aScale; attribute float aPhase; attribute vec3 aColor;
    uniform float uTime, uSpin, uSize; varying vec3 vC; varying float vTw;
    void main(){
      vec3 p = position;
      float r = length(p.xz);
      float ang = uTime * uSpin * 1.4 / (0.6 + r);      // differential rotation
      float c = cos(ang), s = sin(ang);
      p.xz = mat2(c, -s, s, c) * p.xz;
      p.y += sin(uTime * .6 + aPhase * 6.28) * .012;     // slight shimmer
      vec4 mv = modelViewMatrix * vec4(p, 1.);
      gl_Position = projectionMatrix * mv;
      vTw = .7 + .3 * sin(uTime * 2. + aPhase * 40.);
      vC = aColor;
      gl_PointSize = uSize * aScale * (1. / -mv.z);
    }`,
  fragmentShader: `
    varying vec3 vC; varying float vTw;
    void main(){ ${softDisc} gl_FragColor = vec4(vC * a * vTw, a); }`
});

function randn() { return (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 2; }

function buildGalaxy() {
  if (galaxy) { galaxy.geometry.dispose(); scene.remove(galaxy); }
  const n = P.count, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const scl = new Float32Array(n), ph = new Float32Array(n), tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = Math.pow(Math.random(), 1.7);               // dense core
    const r = t * P.radius + 0.05;
    const arm = (i % P.arms) / P.arms * Math.PI * 2;
    const a = arm + r * P.twist;                           // logarithmic-ish spiral
    const spread = (0.05 + r * 0.16) * (1 - t * 0.3);
    const x = Math.cos(a) * r + randn() * spread;
    const z = Math.sin(a) * r + randn() * spread;
    const y = randn() * P.thick * Math.exp(-r * 0.55) ;    // thin disc, puffy bulge
    pos.set([x, y, z], i * 3);
    const k = r / P.radius;
    if (k < .5) tmp.copy(inner).lerp(mid, k * 2); else tmp.copy(mid).lerp(outer, (k - .5) * 2);
    tmp.multiplyScalar(0.55 + Math.random() * 0.7);
    col.set([tmp.r, tmp.g, tmp.b], i * 3);
    scl[i] = (Math.random() < 0.02 ? 2.6 : 0.4 + Math.random() * 0.9) * (1.2 - k * 0.5);
    ph[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aScale', new THREE.BufferAttribute(scl, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  galaxy = new THREE.Points(g, galaxyMat);
  galaxy.frustumCulled = false;
  scene.add(galaxy);
}
buildGalaxy();

// ---------- glowing core + dust lanes (soft sprites) ----------
function glowTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}
const coreTex = glowTexture([[0, 'rgba(255,240,215,1)'], [.15, 'rgba(255,190,120,.65)'], [.45, 'rgba(255,110,170,.18)'], [1, 'rgba(0,0,0,0)']]);
const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: coreTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
core.scale.set(3.6, 3.6, 1); scene.add(core);

// nebula clouds: large faint sprites tinted along the arms
const nebTex = glowTexture([[0, 'rgba(255,255,255,.5)'], [.5, 'rgba(255,255,255,.12)'], [1, 'rgba(255,255,255,0)']]);
const nebulae = new THREE.Group();
const nebColors = ['#7a4dff', '#ff4fa3', '#2fb8ff', '#ff8a5c'];
for (let i = 0; i < 38; i++) {
  const r = 0.8 + Math.random() * P.radius * .9, a = Math.random() * 6.28;
  const m = new THREE.SpriteMaterial({ map: nebTex, color: nebColors[i % 4], opacity: .12 + Math.random() * .12, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const s = new THREE.Sprite(m); const sz = 1.5 + Math.random() * 2.6;
  s.scale.set(sz, sz, 1); s.position.set(Math.cos(a) * r, (Math.random() - .5) * .25, Math.sin(a) * r);
  s.userData = { r, a, v: 0.12 / (0.6 + r) }; nebulae.add(s);
}
scene.add(nebulae);

// ---------- background starfield (twinkling, 3 colour temperatures) ----------
const bgN = 6000, bp = new Float32Array(bgN * 3), bc = new Float32Array(bgN * 3), bs = new Float32Array(bgN), bph = new Float32Array(bgN);
const temps = [new THREE.Color('#9bb8ff'), new THREE.Color('#fff4e0'), new THREE.Color('#ffb98a')];
for (let i = 0; i < bgN; i++) {
  const v = new THREE.Vector3(randn(), randn(), randn()).normalize().multiplyScalar(250 + Math.random() * 400);
  bp.set([v.x, v.y, v.z], i * 3);
  const c = temps[(Math.random() * 3) | 0]; bc.set([c.r, c.g, c.b], i * 3);
  bs[i] = .5 + Math.pow(Math.random(), 4) * 3; bph[i] = Math.random();
}
const bg = new THREE.BufferGeometry();
bg.setAttribute('position', new THREE.BufferAttribute(bp, 3));
bg.setAttribute('aColor', new THREE.BufferAttribute(bc, 3));
bg.setAttribute('aScale', new THREE.BufferAttribute(bs, 1));
bg.setAttribute('aPhase', new THREE.BufferAttribute(bph, 1));
const bgMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
  vertexShader: `
    attribute float aScale, aPhase; attribute vec3 aColor; uniform float uTime, uPR; varying vec3 vC; varying float vT;
    void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv;
      vT = .55 + .45 * sin(uTime * (1. + aPhase * 2.) + aPhase * 50.); vC = aColor; gl_PointSize = aScale * 2.4 * uPR; }`,
  fragmentShader: `varying vec3 vC; varying float vT; void main(){ ${softDisc} gl_FragColor = vec4(vC * a * vT, a); }`
});
const bgStars = new THREE.Points(bg, bgMat); bgStars.frustumCulled = false; scene.add(bgStars);

// ---------- shooting stars ----------
const shots = [];
const shotGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]);
function spawnShot() {
  const m = new THREE.LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending });
  const l = new THREE.Line(shotGeo, m);
  const dir = new THREE.Vector3(randn(), randn() * .4, randn()).normalize();
  l.position.copy(dir).multiplyScalar(-40).add(new THREE.Vector3(randn() * 20, randn() * 12 + 8, randn() * 20));
  l.lookAt(l.position.clone().add(dir)); l.scale.z = 4;
  l.userData = { dir, life: 0 }; scene.add(l); shots.push(l);
}
let nextShot = 2;

// ---------- loop ----------
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.fov = w < h ? 70 : 55; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock(); let t = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), .05);
  if (!paused && !reduce) t += dt;
  galaxyMat.uniforms.uTime.value = t; bgMat.uniforms.uTime.value = t;
  if (!drag && !paused && !reduce) cam.ty += dt * 0.03;                        // slow idle drift
  cam.yaw += (cam.ty - cam.yaw) * .06; cam.pitch += (cam.tp - cam.pitch) * .06; cam.dist += (cam.td - cam.dist) * .06;
  camera.position.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch)).multiplyScalar(cam.dist);
  camera.lookAt(0, 0, 0);
  core.material.opacity = .85 + Math.sin(t * 1.3) * .1;
  bgStars.rotation.y = t * 0.002;
  nebulae.children.forEach(s => { const u = s.userData; u.a += u.v * dt * P.spin; s.position.x = Math.cos(u.a) * u.r; s.position.z = Math.sin(u.a) * u.r; });
  if (!reduce && (nextShot -= dt) < 0) { spawnShot(); nextShot = 3 + Math.random() * 6; }
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i], u = s.userData; u.life += dt;
    s.position.addScaledVector(u.dir, dt * 60);
    s.material.opacity = Math.sin(Math.min(u.life / 1.6, 1) * Math.PI) * .9;
    if (u.life > 1.6) { scene.remove(s); s.material.dispose(); shots.splice(i, 1); }
  }
  renderer.render(scene, camera);
});
})();

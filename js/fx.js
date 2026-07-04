import * as THREE from '../vendor/three.module.js';

// ---------- shared textures ----------

let _softCircle = null;
function softCircleTexture() {
  if (_softCircle) return _softCircle;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _softCircle = new THREE.CanvasTexture(c);
  return _softCircle;
}

let _question = null;
function questionTexture() {
  if (_question) return _question;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.font = '900 96px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(120,60,0,0.9)';
  ctx.strokeText('?', 64, 70);
  const grad = ctx.createLinearGradient(0, 20, 0, 110);
  grad.addColorStop(0, '#fff6d0');
  grad.addColorStop(0.5, '#ffd54f');
  grad.addColorStop(1, '#ff9800');
  ctx.fillStyle = grad;
  ctx.fillText('?', 64, 70);
  _question = new THREE.CanvasTexture(c);
  _question.colorSpace = THREE.SRGBColorSpace;
  return _question;
}

// ---------- item box (iridescent glass cube) ----------

const itemBoxVert = /* glsl */`
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const itemBoxFrag = /* glsl */`
uniform float uTime;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

vec3 hsl2rgb(vec3 c) {
  vec3 rgb = clamp(abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return c.z + c.y * (rgb - 0.5) * (1.0 - abs(2.0 * c.z - 1.0));
}

void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - abs(dot(n, viewDir)), 2.0);
  // Hue flows across the surface and cycles over time, like the MK item box.
  float hue = fract(uTime * 0.22 + vWorldPos.y * 0.35 + (vWorldPos.x + vWorldPos.z) * 0.03 + n.x * 0.1);
  vec3 base = hsl2rgb(vec3(hue, 0.95, 0.55));
  vec3 col = mix(base * 0.75, vec3(1.05), fres * 0.85);
  float alpha = 0.34 + fres * 0.6;
  gl_FragColor = vec4(col, alpha);
}`;

// Returns { group, cube, glow } — caller drives uTime + glow hue each frame.
export function makeItemBox() {
  const group = new THREE.Group();

  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: Math.random() * 20 } },
    vertexShader: itemBoxVert,
    fragmentShader: itemBoxFrag,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cube = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.45, 1.45), mat);
  cube.castShadow = true;
  cube.renderOrder = 3;

  const q = new THREE.Sprite(new THREE.SpriteMaterial({
    map: questionTexture(), transparent: true, depthWrite: false,
  }));
  q.scale.set(1.15, 1.15, 1);
  q.renderOrder = 2;

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: softCircleTexture(), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.4,
  }));
  glow.scale.set(3.4, 3.4, 1);
  glow.renderOrder = 1;

  group.add(glow, q, cube);
  return { group, cube, glow };
}

// ---------- item meshes ----------

export function makeShellMesh(color) {
  const group = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 })
  );
  // White studs on the dome
  const studGeo = new THREE.SphereGeometry(0.09, 8, 6);
  const studMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.4 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const stud = new THREE.Mesh(studGeo, studMat);
    stud.position.set(Math.cos(a) * 0.32, 0.36, Math.sin(a) * 0.32);
    group.add(stud);
  }
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.48, 0.09, 10, 24),
    new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.35 })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.05;
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.34, 0.16, 20),
    new THREE.MeshStandardMaterial({ color: 0xffe0b2, roughness: 0.6 })
  );
  base.position.y = -0.05;
  group.add(dome, rim, base);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

export function makeBananaMesh() {
  const group = new THREE.Group();
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.42, 0.05, 0),
    new THREE.Vector3(0, 0.62, 0),
    new THREE.Vector3(0.42, 0.05, 0),
  );
  const body = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 14, 0.16, 10),
    new THREE.MeshPhysicalMaterial({ color: 0xffe135, roughness: 0.45, clearcoat: 0.5 })
  );
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.8 });
  for (const x of [-0.42, 0.42]) {
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), tipMat);
    tip.position.set(x, 0.05, 0);
    group.add(tip);
  }
  group.add(body);
  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return group;
}

// ---------- particle bursts ----------

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.bursts = [];
  }

  burst(pos, colorA = 0xffe082, colorB = 0x80d8ff, count = 30, opts = {}) {
    const { life = 0.8, size = 0.3, speed = 1 } = opts;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const vel = [];
    const ca = new THREE.Color(colorA), cb = new THREE.Color(colorB), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = pos.y;
      positions[i * 3 + 2] = pos.z;
      const theta = Math.random() * Math.PI * 2;
      const up = Math.random() * 0.9 + 0.15;
      const r = (3 + Math.random() * 6) * speed;
      vel.push(new THREE.Vector3(Math.cos(theta) * r * (1 - up * 0.5), up * r, Math.sin(theta) * r * (1 - up * 0.5)));
      c.lerpColors(ca, cb, Math.random());
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size, map: softCircleTexture(), vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.bursts.push({ points, vel, age: 0, life });
  }

  update(dt) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        b.points.material.dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      const arr = b.points.geometry.attributes.position.array;
      for (let j = 0; j < b.vel.length; j++) {
        const v = b.vel[j];
        arr[j * 3] += v.x * dt;
        arr[j * 3 + 1] += v.y * dt;
        arr[j * 3 + 2] += v.z * dt;
        v.multiplyScalar(1 - 2.5 * dt); // air drag
        v.y -= 4 * dt;                  // gentle gravity
      }
      b.points.geometry.attributes.position.needsUpdate = true;
      b.points.material.opacity = 1 - b.age / b.life;
    }
  }
}

// ---------- skid marks ----------

// Ring buffer of dark quads laid along the rear wheels while drifting/spinning.
export class SkidMarks {
  constructor(scene, maxQuads = 1200) {
    this.max = maxQuads;
    this.head = 0;
    this.positions = new Float32Array(maxQuads * 6 * 3); // 2 triangles per quad
    const geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.positions, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.attr);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x141414, transparent: true, opacity: 0.4, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.last = new Map(); // kart -> { l, r } previous wheel positions
  }

  // Call every frame the kart is sliding; lays a strip since the previous call.
  emit(kart) {
    const l = kart.wheelWorld(-1);
    const r = kart.wheelWorld(1);
    const prev = this.last.get(kart);
    if (prev && prev.l.distanceToSquared(l) < 25) { // skip teleports/respawns
      this._quad(prev.l, l);
      this._quad(prev.r, r);
    }
    this.last.set(kart, { l, r });
  }

  // Call when the kart stops sliding so the next drift starts a fresh strip.
  break(kart) { this.last.delete(kart); }

  _quad(a, b, width = 0.3) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const px = (-dz / len) * width / 2, pz = (dx / len) * width / 2;
    const y = 0.025;
    const o = this.head * 18;
    const p = this.positions;
    // triangle 1: a-left, b-left, a-right — triangle 2: a-right, b-left, b-right
    p[o] = a.x - px; p[o + 1] = y; p[o + 2] = a.z - pz;
    p[o + 3] = b.x - px; p[o + 4] = y; p[o + 5] = b.z - pz;
    p[o + 6] = a.x + px; p[o + 7] = y; p[o + 8] = a.z + pz;
    p[o + 9] = a.x + px; p[o + 10] = y; p[o + 11] = a.z + pz;
    p[o + 12] = b.x - px; p[o + 13] = y; p[o + 14] = b.z - pz;
    p[o + 15] = b.x + px; p[o + 16] = y; p[o + 17] = b.z + pz;
    this.head = (this.head + 1) % this.max;
    this.attr.needsUpdate = true;
  }
}

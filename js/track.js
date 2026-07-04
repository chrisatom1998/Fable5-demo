import * as THREE from '../vendor/three.module.js';

export const ROAD_HALF_WIDTH = 8;   // drivable half-width
export const WALL_HALF_WIDTH = 15;  // hard outer limit (invisible wall)

// ---------- procedural textures ----------

function canvasTexture(size, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function asphaltTexture() {
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = '#3a3a40';
    ctx.fillRect(0, 0, s, s);
    // grain
    for (let i = 0; i < 9000; i++) {
      const g = 40 + Math.random() * 40;
      ctx.fillStyle = `rgba(${g},${g},${g + 6},${0.25 + Math.random() * 0.3})`;
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    // edge lines (u axis = across the road)
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(s * 0.025, 0, s * 0.02, s);
    ctx.fillRect(s * 0.955, 0, s * 0.02, s);
    // dashed centre line (v axis = along the road)
    ctx.fillStyle = '#f2c744';
    for (let y = 0; y < s; y += s / 4) ctx.fillRect(s * 0.492, y, s * 0.016, s / 8);
  });
}

function grassTexture() {
  return canvasTexture(512, (ctx, s) => {
    ctx.fillStyle = '#4c8a3f';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 14000; i++) {
      const shade = Math.random();
      ctx.fillStyle = shade < 0.5 ? 'rgba(58,116,48,0.5)' : 'rgba(110,170,80,0.45)';
      ctx.fillRect(Math.random() * s, Math.random() * s, 2, 3);
    }
  }, 80, 80);
}

function curbTexture() {
  return canvasTexture(64, (ctx, s) => {
    ctx.fillStyle = '#d32f2f';
    ctx.fillRect(0, 0, s, s / 2);
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(0, s / 2, s, s / 2);
  });
}

function checkerTexture() {
  return canvasTexture(128, (ctx, s) => {
    const n = 8, cell = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#111' : '#fafafa';
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  });
}

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 512;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#0d47a1');
  grad.addColorStop(0.45, '#42a5f5');
  grad.addColorStop(0.62, '#bbdefb');
  grad.addColorStop(0.75, '#ffe9c4');
  grad.addColorStop(1.0, '#ffd9a0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- track ----------

export class Track {
  constructor(scene) {
    this.scene = scene;

    // Closed circuit control points (x, z), flat on y=0.
    const ctrl = [
      [0, 0], [70, -8], [120, 14], [150, 62], [130, 115],
      [80, 140], [30, 118], [-20, 142], [-78, 150], [-118, 112],
      [-128, 60], [-100, 16], [-50, -6],
    ].map(([x, z]) => new THREE.Vector3(x, 0, z));
    this.curve = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.5);

    // Dense samples with tangents, normals (pointing left of travel) and arc length.
    this.N = 900;
    this.samples = [];
    let dist = 0;
    let prev = null;
    for (let i = 0; i < this.N; i++) {
      const t = i / this.N;
      const pos = this.curve.getPointAt(t);
      const tan = this.curve.getTangentAt(t).setY(0).normalize();
      const normal = new THREE.Vector3(-tan.z, 0, tan.x); // left side
      if (prev) dist += pos.distanceTo(prev);
      this.samples.push({ pos, tan, normal, dist, curvature: 0 });
      prev = pos;
    }
    this.length = dist + this.samples[this.N - 1].pos.distanceTo(this.samples[0].pos);

    // Curvature (turn angle per meter) for AI speed limits, smoothed.
    for (let i = 0; i < this.N; i++) {
      const a = this.samples[(i + this.N - 6) % this.N].tan;
      const b = this.samples[(i + 6) % this.N].tan;
      const seg = this.length / this.N * 12;
      this.samples[i].curvature = Math.acos(Math.min(1, Math.max(-1, a.dot(b)))) / seg;
    }

    this._buildMeshes();
  }

  sample(i) { return this.samples[((i % this.N) + this.N) % this.N]; }

  // Find the nearest sample index to a world position. `hint` limits the search
  // to a window around a previous result; pass undefined for a full scan.
  nearestIndex(pos, hint) {
    let best = -1, bestD = Infinity;
    const scan = (from, to) => {
      for (let j = from; j < to; j++) {
        const s = this.sample(j);
        const dx = pos.x - s.pos.x, dz = pos.z - s.pos.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = ((j % this.N) + this.N) % this.N; }
      }
    };
    if (hint === undefined) scan(0, this.N);
    else scan(hint - 40, hint + 41);
    return best;
  }

  // Signed lateral offset from the centreline (positive = left of travel).
  lateralAt(pos, index) {
    const s = this.sample(index);
    return (pos.x - s.pos.x) * s.normal.x + (pos.z - s.pos.z) * s.normal.z;
  }

  _ribbon(halfFrom, halfTo, y, material, vScale) {
    // Builds a closed ribbon between two lateral offsets along the whole track.
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i <= this.N; i++) {
      const s = this.sample(i);
      const v = (i === this.N ? this.length : s.dist) / vScale;
      const a = s.pos.clone().addScaledVector(s.normal, halfFrom);
      const b = s.pos.clone().addScaledVector(s.normal, halfTo);
      positions.push(a.x, y, a.z, b.x, y, b.z);
      uvs.push(0, v, 1, v);
      if (i < this.N) {
        const k = i * 2;
        indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); // wound so faces point up
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  _buildMeshes() {
    const scene = this.scene;

    // Sky dome
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(900, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false })
    );
    scene.add(sky);

    // Ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1600, 1600),
      new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);

    // Road + curbs
    const road = this._ribbon(ROAD_HALF_WIDTH, -ROAD_HALF_WIDTH, 0.01,
      new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.9, metalness: 0.05 }), 10);
    scene.add(road);
    const curbMat = new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.8 });
    scene.add(this._ribbon(ROAD_HALF_WIDTH + 1.2, ROAD_HALF_WIDTH, 0.015, curbMat, 3));
    scene.add(this._ribbon(-ROAD_HALF_WIDTH, -ROAD_HALF_WIDTH - 1.2, 0.015, curbMat, 3));

    // Start/finish line
    const s0 = this.sample(0);
    const startLine = new THREE.Mesh(
      new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, 3),
      new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.7 })
    );
    startLine.rotation.x = -Math.PI / 2;
    startLine.position.copy(s0.pos).setY(0.02);
    startLine.rotation.z = Math.atan2(s0.tan.x, s0.tan.z);
    startLine.receiveShadow = true;
    scene.add(startLine);

    // Start arch
    const archMat = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.5 });
    const postGeo = new THREE.CylinderGeometry(0.5, 0.5, 9, 12);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, archMat);
      post.position.copy(s0.pos).addScaledVector(s0.normal, side * (ROAD_HALF_WIDTH + 2)).setY(4.5);
      post.castShadow = true;
      scene.add(post);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(ROAD_HALF_WIDTH * 2 + 5, 1.6, 0.5),
      new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.6 })
    );
    banner.position.copy(s0.pos).setY(8.6);
    banner.rotation.y = Math.atan2(s0.tan.x, s0.tan.z);
    banner.castShadow = true;
    scene.add(banner);

    this._plantScenery();
    this._addClouds();
  }

  _plantScenery() {
    // Trees scattered off the track.
    const trunkGeo = new THREE.CylinderGeometry(0.3, 0.45, 2.4, 8);
    const leafGeo = new THREE.ConeGeometry(2.2, 4.5, 9);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: 1 });
    const leafMats = [0x2e7d32, 0x388e3c, 0x1b5e20].map(c =>
      new THREE.MeshStandardMaterial({ color: c, roughness: 1 }));
    const trees = new THREE.Group();
    let placed = 0, guard = 0;
    while (placed < 110 && guard++ < 3000) {
      const x = (Math.random() * 2 - 1) * 260;
      const z = -80 + Math.random() * 320;
      const p = new THREE.Vector3(x, 0, z);
      const idx = this.nearestIndex(p);
      const lat = Math.abs(this.lateralAt(p, idx));
      if (lat < WALL_HALF_WIDTH + 6) continue; // keep clear of the racing corridor
      const scale = 0.8 + Math.random() * 1.3;
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.2;
      const leaves = new THREE.Mesh(leafGeo, leafMats[placed % leafMats.length]);
      leaves.position.y = 4.2;
      trunk.castShadow = leaves.castShadow = true;
      tree.add(trunk, leaves);
      tree.scale.setScalar(scale);
      tree.position.set(x, 0, z);
      trees.add(tree);
      placed++;
    }
    this.scene.add(trees);

    // Distant mountains
    const mountainMat = new THREE.MeshStandardMaterial({ color: 0x5c6bc0, roughness: 1, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const r = 480 + Math.random() * 160;
      const m = new THREE.Mesh(new THREE.ConeGeometry(60 + Math.random() * 90, 90 + Math.random() * 120, 5), mountainMat);
      m.position.set(Math.cos(angle) * r + 10, 0, Math.sin(angle) * r + 70);
      this.scene.add(m);
    }
  }

  _addClouds() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    for (let i = 0; i < 16; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, fog: false }));
      sprite.position.set((Math.random() * 2 - 1) * 500, 90 + Math.random() * 70, -100 + Math.random() * 500);
      sprite.scale.set(90 + Math.random() * 80, 34 + Math.random() * 26, 1);
      this.scene.add(sprite);
    }
  }
}

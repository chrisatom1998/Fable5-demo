import * as THREE from '../vendor/three.module.js';
import { ROAD_HALF_WIDTH, WALL_HALF_WIDTH } from './track.js';
import { makeItemBox, makeShellMesh, makeBananaMesh } from './fx.js';

export const ITEM_INFO = {
  mushroom: { icon: '🍄', label: 'Boost' },
  triple: { icon: '🍄³', label: 'Triple Boost' },
  green: { icon: '🐢', label: 'Green Shell' },
  red: { icon: '🎯', label: 'Homing Shell' },
  banana: { icon: '🍌', label: 'Banana' },
  star: { icon: '⭐', label: 'Star' },
  lightning: { icon: '⚡', label: 'Lightning' },
};

// Weighted item tables by race position (like Mario Kart: leaders get junk, stragglers get bombs).
const TABLES = {
  front: [['banana', 32], ['green', 34], ['mushroom', 22], ['red', 12]],
  mid: [['green', 18], ['red', 24], ['mushroom', 22], ['banana', 10], ['triple', 16], ['star', 7], ['lightning', 3]],
  back: [['mushroom', 12], ['triple', 28], ['red', 14], ['star', 26], ['lightning', 20]],
};

export function rollItem(rank, total) {
  const p = (rank - 1) / Math.max(1, total - 1); // 0 = leader, 1 = last
  const table = p < 0.25 ? TABLES.front : p < 0.7 ? TABLES.mid : TABLES.back;
  const sum = table.reduce((a, [, w]) => a + w, 0);
  let r = Math.random() * sum;
  for (const [id, w] of table) { r -= w; if (r <= 0) return id; }
  return 'mushroom';
}

export class ItemManager {
  constructor(scene, track, audio, fx) {
    this.scene = scene;
    this.track = track;
    this.audio = audio;
    this.fx = fx;
    this.boxes = [];
    this.shells = [];   // { mesh, pos, dir, speed, life, bounces, homing, target, owner }
    this.bananas = [];  // { mesh, pos, owner }
    this.time = 0;

    this._buildBoxes();
  }

  _buildBoxes() {
    // Rows of 3 boxes at intervals around the circuit.
    const rows = [110, 330, 560, 780];
    for (const idx of rows) {
      for (const lat of [-4.5, 0, 4.5]) {
        const s = this.track.sample(idx);
        const { group, cube, glow } = makeItemBox();
        const pos = s.pos.clone().addScaledVector(s.normal, lat).setY(1.15);
        group.position.copy(pos);
        this.scene.add(group);
        this.boxes.push({ group, cube, glow, pos, respawn: 0, spawnScale: 1, phase: Math.random() * Math.PI * 2 });
      }
    }
  }

  // Fired by a kart using its held item. `karts` must be rank-sorted access for red shells.
  use(kart, karts, onEvent) {
    let item = kart.item;
    if (!item) return;

    if (item === 'triple') {
      kart.tripleCharges = (kart.tripleCharges || 0) === 0 ? 3 : kart.tripleCharges;
      kart.tripleCharges--;
      kart.applyBoost(1.6);
      this.audio.boost();
      if (kart.tripleCharges <= 0) kart.item = null;
      return;
    }

    kart.item = null;
    switch (item) {
      case 'mushroom':
        kart.applyBoost(1.7);
        this.audio.boost();
        break;
      case 'star':
        kart.applyStar();
        this.audio.pickup();
        break;
      case 'lightning': {
        this.audio.lightning();
        for (const other of karts) {
          if (other !== kart) other.applyLightning();
        }
        onEvent?.('lightning', kart);
        break;
      }
      case 'banana': {
        const back = new THREE.Vector3(Math.sin(kart.heading), 0, Math.cos(kart.heading)).multiplyScalar(-2.5);
        const mesh = makeBananaMesh();
        mesh.rotation.y = Math.random() * Math.PI * 2;
        mesh.position.copy(kart.pos).add(back).setY(0.12);
        this.scene.add(mesh);
        this.bananas.push({ mesh, pos: mesh.position, owner: kart, armDelay: 0.6 });
        break;
      }
      case 'green':
      case 'red': {
        const dir = new THREE.Vector3(Math.sin(kart.heading), 0, Math.cos(kart.heading));
        const mesh = makeShellMesh(item === 'red' ? 0xc62828 : 0x2e7d32);
        mesh.position.copy(kart.pos).addScaledVector(dir, 2.2).setY(0.35);
        this.scene.add(mesh);
        let target = null;
        if (item === 'red') {
          // Home on the racer immediately ahead in the standings.
          const sorted = [...karts].sort((a, b) => a.rank - b.rank);
          const i = sorted.indexOf(kart);
          target = i > 0 ? sorted[i - 1] : null;
        }
        this.shells.push({
          mesh, pos: mesh.position, dir, speed: 52, life: item === 'red' ? 9 : 6,
          bounces: 3, homing: item === 'red', target, owner: kart, armDelay: 0.25,
        });
        this.audio.fire();
        break;
      }
    }
  }

  update(dt, karts, onEvent) {
    this.time += dt;

    // Item boxes: spin, bob, hue-cycle, respawn, collect.
    for (const box of this.boxes) {
      if (box.respawn > 0) {
        box.respawn -= dt;
        if (box.respawn <= 0) {
          box.group.visible = true;
          box.spawnScale = 0.01; // pop back in
        }
        continue;
      }
      if (box.spawnScale < 1) {
        box.spawnScale = Math.min(1, box.spawnScale + dt * 3);
        const e = 1 - Math.pow(1 - box.spawnScale, 3); // ease-out
        box.group.scale.setScalar(e);
      }
      box.cube.material.uniforms.uTime.value = this.time;
      box.cube.rotation.y += dt * 1.4;
      box.cube.rotation.x += dt * 0.8;
      box.glow.material.color.setHSL((this.time * 0.22 + box.phase) % 1, 0.9, 0.7);
      box.group.position.y = 1.15 + Math.sin(this.time * 2 + box.phase) * 0.15;
      for (const kart of karts) {
        if (kart.finished) continue;
        if (kart.pos.distanceToSquared(box.group.position) < 2.2 * 2.2) {
          box.respawn = 3;
          box.group.visible = false;
          this.fx.burst(box.group.position, 0xffe082, 0x80d8ff);
          if (!kart.item) {
            kart.item = rollItem(kart.rank, karts.length);
            kart.tripleCharges = kart.item === 'triple' ? 3 : 0;
            if (kart.isPlayer) this.audio.pickup();
            onEvent?.('pickup', kart);
          }
          break;
        }
      }
    }

    // Shells
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.life -= dt;
      sh.armDelay = Math.max(0, sh.armDelay - dt);
      if (sh.life <= 0) { this._removeShell(i); continue; }

      if (sh.homing && sh.target && !sh.target.finished) {
        // Steer toward the target with a limited turn rate.
        const want = sh.target.pos.clone().sub(sh.pos).setY(0).normalize();
        const maxTurn = 2.6 * dt;
        const angle = sh.dir.angleTo(want);
        if (angle > 1e-4) {
          const tlerp = Math.min(1, maxTurn / angle);
          sh.dir.lerp(want, tlerp).normalize();
        }
      }
      sh.pos.addScaledVector(sh.dir, sh.speed * dt);
      sh.mesh.rotation.y += dt * 10;

      // Bounce off the outer walls.
      const idx = this.track.nearestIndex(sh.pos);
      const lat = this.track.lateralAt(sh.pos, idx);
      if (Math.abs(lat) > WALL_HALF_WIDTH - 0.5) {
        if (--sh.bounces < 0) { this._removeShell(i); continue; }
        const n = this.track.sample(idx).normal.clone().multiplyScalar(-Math.sign(lat));
        sh.dir.reflect(n.negate()).setY(0).normalize();
        const clamped = Math.sign(lat) * (WALL_HALF_WIDTH - 0.6);
        const s = this.track.sample(idx);
        sh.pos.copy(s.pos).addScaledVector(s.normal, clamped).setY(0.5);
      }

      // Hit karts
      for (const kart of karts) {
        if (kart === sh.owner && sh.armDelay > 0) continue;
        if (kart.pos.distanceToSquared(sh.pos) < 1.6 * 1.6) {
          if (kart.applySpin()) {
            if (kart.isPlayer || sh.owner?.isPlayer) this.audio.hit();
            onEvent?.('shellHit', kart);
          }
          this.fx.burst(sh.pos, 0xffab40, 0xff5252, 22);
          this._removeShell(i);
          break;
        }
      }
    }

    // Bananas
    for (let i = this.bananas.length - 1; i >= 0; i--) {
      const b = this.bananas[i];
      b.armDelay = Math.max(0, b.armDelay - dt);
      for (const kart of karts) {
        if (kart === b.owner && b.armDelay > 0) continue;
        if (kart.pos.distanceToSquared(b.pos) < 1.5 * 1.5) {
          if (kart.applySpin()) {
            if (kart.isPlayer) this.audio.hit();
            onEvent?.('bananaHit', kart);
          }
          this.fx.burst(b.pos, 0xffe135, 0xfff59d, 18);
          this.scene.remove(b.mesh);
          this.bananas.splice(i, 1);
          break;
        }
      }
    }
  }

  _removeShell(i) {
    this.scene.remove(this.shells[i].mesh);
    this.shells.splice(i, 1);
  }

  // Hazard positions the AI might want to dodge.
  get hazards() {
    return this.bananas.map(b => b.pos).concat(this.shells.map(s => s.pos));
  }
}

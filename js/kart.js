import * as THREE from '../vendor/three.module.js';
import { ROAD_HALF_WIDTH, WALL_HALF_WIDTH } from './track.js';

const UP = new THREE.Vector3(0, 1, 0);

function nameSprite(text, colorHex) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText(text, 128, 34);
  ctx.fillStyle = '#' + colorHex.toString(16).padStart(6, '0');
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(3, 0.75, 1);
  sprite.position.y = 2.4;
  return sprite;
}

// Builds a stylised kart + driver out of primitives. Returns { group, wheels, bodyMats, flame }.
function buildKartMesh(character) {
  const group = new THREE.Group();
  const bodyMats = [];
  const mat = (color, opts = {}) => {
    // Car-paint look: clearcoat over a slightly metallic base (needs scene.environment).
    const m = new THREE.MeshPhysicalMaterial({
      color, roughness: 0.38, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12, ...opts,
    });
    bodyMats.push(m);
    return m;
  };
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.9 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xcfd8dc, roughness: 0.2, metalness: 0.9 });

  // Chassis
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 2.6), mat(character.color));
  chassis.position.y = 0.5;
  group.add(chassis);

  // Nose cone
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.65, 1.0, 4), mat(character.color));
  nose.rotation.x = -Math.PI / 2;
  nose.rotation.y = Math.PI / 4;
  nose.position.set(0, 0.5, 1.7);
  group.add(nose);

  // Cockpit rim + seat
  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.25, 1.1), mat(character.accent, { roughness: 0.6, metalness: 0.1 }));
  rim.position.set(0, 0.75, -0.15);
  group.add(rim);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.25), dark);
  seat.position.set(0, 1.0, -0.75);
  group.add(seat);

  // Rear spoiler + engine
  const engine = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.5), chrome);
  engine.position.set(0, 0.65, -1.15);
  group.add(engine);
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.5, 8), chrome);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(side * 0.3, 0.72, -1.5);
    group.add(pipe);
  }

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16);
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.36, 8);
  const wheels = [];
  for (const [x, z, front] of [[-0.85, 1.0, true], [0.85, 1.0, true], [-0.85, -0.95, false], [0.85, -0.95, false]]) {
    const pivot = new THREE.Group();      // steers (front only)
    pivot.position.set(x, 0.42, z);
    const spinner = new THREE.Group();    // spins with speed
    const tire = new THREE.Mesh(wheelGeo, dark);
    tire.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.rotation.z = Math.PI / 2;
    spinner.add(tire, hub);
    pivot.add(spinner);
    group.add(pivot);
    wheels.push({ pivot, spinner, front });
  }

  // Driver
  const driver = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.38, 0.6, 10), mat(character.accent, { roughness: 0.7, metalness: 0 }));
  torso.position.y = 1.15;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), new THREE.MeshStandardMaterial({ color: character.skin, roughness: 0.6 }));
  head.position.y = 1.65;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(character.color));
  helmet.position.y = 1.68;
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.33, 12, 8, -0.5, 1.0, Math.PI * 0.35, Math.PI * 0.25),
    new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.1, metalness: 0.5 }));
  visor.position.y = 1.66;
  visor.rotation.y = Math.PI / 2;
  driver.add(torso, head, helmet, visor);
  driver.position.z = -0.35;
  group.add(driver);

  // Boost flame (hidden unless boosting): white-hot core inside an orange plume.
  const flame = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(0.3, 1.4, 10),
    new THREE.MeshBasicMaterial({ color: 0xff7020, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 1.0, 8),
    new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  outer.position.y = -0.15;
  flame.add(outer, core);
  flame.rotation.x = -Math.PI / 2; // cone tips point backwards (-Z)
  flame.position.set(0, 0.72, -1.9);
  flame.visible = false;
  group.add(flame);

  group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group, wheels, bodyMats, flame };
}

export class Kart {
  constructor(character, track, { isPlayer = false } = {}) {
    this.character = character;
    this.track = track;
    this.isPlayer = isPlayer;

    // Stats 0..1 -> physics numbers
    this.maxSpeedBase = 30 + character.speed * 10;       // m/s
    this.accelRate = 17 + character.accel * 15;          // m/s^2
    this.steerRate = 1.7 + character.handling * 1.2;     // rad/s at full lock
    this.mass = 0.6 + character.weight * 0.9;

    const built = buildKartMesh(character);
    this.group = built.group;
    this.wheels = built.wheels;
    this.bodyMats = built.bodyMats;
    this.flame = built.flame;
    this.baseEmissive = this.bodyMats.map(m => m.emissive.clone());
    if (!isPlayer) this.group.add(nameSprite(character.name, character.color));

    // Dynamic state
    this.pos = new THREE.Vector3();
    this.heading = 0;            // radians, 0 = +z
    this.speed = 0;
    this.steer = 0;              // -1..1 (set by controller each frame)
    this.throttle = 0;           // -1..1
    this.controlsEnabled = false;

    // Status effects
    this.spinTimer = 0;
    this.boostTimer = 0;
    this.starTimer = 0;
    this.shrinkTimer = 0;

    // Drifting (player only — set driftInput each frame)
    this.driftInput = false;
    this.drifting = false;
    this.driftDir = 0;         // -1 left, +1 right
    this.driftCharge = 0;
    this.hopTimer = 0;
    this.justMiniTurbo = 0;    // set to the stage (1|2) for one frame on release

    // Items
    this.item = null;            // item type id or null
    this.tripleCharges = 0;

    // Race progress
    this.trackIndex = 0;
    this.lateral = 0;
    this.progress = 0;           // metres travelled along the track (unwrapped)
    this.lap = 1;
    this.finished = false;
    this.finishTime = 0;
    this.rank = 1;

    this.wheelSpin = 0;
    this.visualSpin = 0;
  }

  placeOnGrid(sampleIndex, lateralOffset) {
    const s = this.track.sample(sampleIndex);
    this.pos.copy(s.pos).addScaledVector(s.normal, lateralOffset);
    this.heading = Math.atan2(s.tan.x, s.tan.z);
    this.trackIndex = sampleIndex;
    this.progress = s.dist - this.track.length; // grid sits just before the line -> lap 1 starts at 0
    this.lap = 1;
    this.syncMesh();
  }

  get maxSpeed() {
    let v = this.maxSpeedBase;
    if (this.boostTimer > 0) v *= 1.45;
    if (this.starTimer > 0) v *= 1.22;
    if (this.shrinkTimer > 0) v *= 0.55;
    if (this.offroad && this.boostTimer <= 0 && this.starTimer <= 0) v *= 0.45;
    return v;
  }

  applyBoost(dur = 1.6) { this.boostTimer = Math.max(this.boostTimer, dur); }

  // 0 = charging, 1 = blue sparks (small turbo), 2 = orange sparks (big turbo)
  get driftStage() {
    return this.driftCharge >= 2.0 ? 2 : this.driftCharge >= 0.9 ? 1 : 0;
  }

  // World position of a rear wheel (side: -1 left, +1 right) for sparks/skid marks.
  wheelWorld(side) {
    const a = this.group.rotation.y;
    const x = side * 0.85, z = -0.95;
    return new THREE.Vector3(
      this.pos.x + x * Math.cos(a) + z * Math.sin(a),
      0.03,
      this.pos.z - x * Math.sin(a) + z * Math.cos(a),
    );
  }

  applySpin() {
    if (this.starTimer > 0 || this.boostTimer > 0.8) return false; // star (and fresh boost ~ mushroom i-frames) protects
    this.spinTimer = 1.1;
    this.speed *= 0.25;
    return true;
  }

  applyLightning() {
    if (this.starTimer > 0) return;
    this.shrinkTimer = 4.5;
    this.speed *= 0.4;
  }

  applyStar() { this.starTimer = 7.5; }

  update(dt) {
    // Timers
    this.spinTimer = Math.max(0, this.spinTimer - dt);
    this.boostTimer = Math.max(0, this.boostTimer - dt);
    this.starTimer = Math.max(0, this.starTimer - dt);
    this.shrinkTimer = Math.max(0, this.shrinkTimer - dt);

    const spinning = this.spinTimer > 0;
    const throttle = (this.controlsEnabled && !spinning) ? this.throttle : 0;
    let steer = (this.controlsEnabled && !spinning) ? this.steer : 0;

    // Drift state machine
    this.justMiniTurbo = 0;
    this.hopTimer = Math.max(0, this.hopTimer - dt);
    const wantDrift = this.controlsEnabled && !spinning && this.driftInput && this.speed > 12;
    if (!this.drifting && wantDrift && Math.abs(steer) > 0.25) {
      this.drifting = true;
      this.driftDir = Math.sign(steer);
      this.driftCharge = 0;
      this.hopTimer = 0.26;
    } else if (this.drifting && !wantDrift) {
      const stage = this.driftStage;
      if (!spinning && stage > 0) {
        this.applyBoost(stage === 2 ? 1.4 : 0.8);
        this.justMiniTurbo = stage;
      }
      this.drifting = false;
      this.driftCharge = 0;
    } else if (this.drifting) {
      this.driftCharge += dt * (0.5 + Math.abs(steer));
      // Locked into the drift direction; steering tightens or loosens the arc.
      steer = this.driftDir * 0.8 + steer * 0.6;
    }

    // Longitudinal
    const topSpeed = this.maxSpeed;
    if (this.boostTimer > 0) {
      this.speed += this.accelRate * 2.2 * dt;
    } else if (throttle > 0) {
      this.speed += this.accelRate * throttle * dt;
    } else if (throttle < 0) {
      this.speed += (this.speed > 0.5 ? -38 : -this.accelRate * 0.5) * dt; // brake, then reverse
    }
    // Drag + rolling resistance
    this.speed -= this.speed * 0.45 * dt;
    if (throttle === 0 && this.boostTimer <= 0) this.speed -= Math.sign(this.speed) * 3 * dt;
    this.speed = Math.min(topSpeed, Math.max(-9, this.speed));
    if (spinning) this.speed *= Math.pow(0.2, dt);

    // Steering (less effective when nearly stopped, slightly damped at top speed)
    const speedFactor = Math.min(1, Math.abs(this.speed) / 9) * (1 - 0.25 * Math.min(1, Math.abs(this.speed) / this.maxSpeedBase));
    this.heading -= steer * this.steerRate * speedFactor * dt * Math.sign(this.speed || 1);

    // Integrate — while drifting the kart travels wide of where the nose points
    const moveHeading = this.heading + (this.drifting ? this.driftDir * 0.3 : 0);
    const dir = new THREE.Vector3(Math.sin(moveHeading), 0, Math.cos(moveHeading));
    this.pos.addScaledVector(dir, this.speed * dt);

    // Track query
    this.trackIndex = this.track.nearestIndex(this.pos, this.trackIndex);
    this.lateral = this.track.lateralAt(this.pos, this.trackIndex);
    this.offroad = Math.abs(this.lateral) > ROAD_HALF_WIDTH + 0.8;

    // Invisible outer wall
    if (Math.abs(this.lateral) > WALL_HALF_WIDTH) {
      const s = this.track.sample(this.trackIndex);
      const clamped = Math.sign(this.lateral) * WALL_HALF_WIDTH;
      this.pos.copy(s.pos).addScaledVector(s.normal, clamped);
      if (!this.atWall) this.speed *= 0.55;        // impact penalty, once per contact
      this.speed *= Math.pow(0.35, dt);            // scrubbing along the wall
      // Nudge heading back toward the track direction
      const trackHeading = Math.atan2(s.tan.x, s.tan.z);
      let dh = trackHeading - this.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      this.heading += dh * Math.min(1, 4 * dt);
      this.atWall = true;
    } else {
      this.atWall = false;
    }

    // Lap progress (unwrapped arc length)
    const distAlong = this.track.sample(this.trackIndex).dist;
    const prevAlong = ((this.progress % this.track.length) + this.track.length) % this.track.length;
    let delta = distAlong - prevAlong;
    if (delta < -this.track.length / 2) delta += this.track.length;
    if (delta > this.track.length / 2) delta -= this.track.length;
    this.progress += delta;
    this.lap = Math.max(1, Math.floor(this.progress / this.track.length) + 1);

    // Visuals
    this.wheelSpin += this.speed * dt * 2.4;
    if (spinning) this.visualSpin = (this.spinTimer / 1.1) * Math.PI * 4;
    else this.visualSpin = 0;
    this.syncMesh(dt);
  }

  syncMesh(dt = 0) {
    this.group.position.copy(this.pos);
    // Nose tucks into the corner while drifting; small hop on drift start.
    this.group.rotation.y = this.heading + this.visualSpin - (this.drifting ? this.driftDir * 0.28 : 0);
    this.group.position.y = this.hopTimer > 0 ? Math.sin((1 - this.hopTimer / 0.26) * Math.PI) * 0.3 : 0;

    for (const w of this.wheels) {
      w.spinner.rotation.x = this.wheelSpin;
      if (w.front) w.pivot.rotation.y = -this.steer * 0.45;
    }

    // Shrink (lightning) scale
    const targetScale = this.shrinkTimer > 0 ? 0.5 : 1;
    const s = this.group.scale.x + (targetScale - this.group.scale.x) * Math.min(1, dt * 6);
    this.group.scale.setScalar(dt ? s : targetScale);

    // Boost flame
    this.flame.visible = this.boostTimer > 0;
    if (this.flame.visible) this.flame.scale.setScalar(0.7 + Math.random() * 0.6);

    // Star rainbow glow
    if (this.starTimer > 0) {
      const hue = (performance.now() * 0.001) % 1;
      for (const m of this.bodyMats) m.emissive.setHSL(hue, 1, 0.4);
    } else if (this.bodyMats[0].emissive.r !== this.baseEmissive[0].r) {
      this.bodyMats.forEach((m, i) => m.emissive.copy(this.baseEmissive[i]));
    }
  }
}

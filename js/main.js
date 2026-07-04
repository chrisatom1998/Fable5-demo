import * as THREE from '../vendor/three.module.js';
import { CHARACTERS } from './characters.js';
import { Track } from './track.js';
import { Kart } from './kart.js';
import { AIDriver } from './ai.js';
import { ItemManager, ITEM_INFO } from './items.js';
import { FX, SkidMarks } from './fx.js';
import { EffectComposer } from '../vendor/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/jsm/postprocessing/OutputPass.js';
import { Input } from './input.js';
import { HUD } from './hud.js';
import { GameAudio } from './audio.js';

const TOTAL_LAPS = Math.max(1, parseInt(new URLSearchParams(location.search).get('laps'), 10) || 3);
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];

// ---------- renderer / scene ----------

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe8ff, 180, 750);

const camera = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.1, 2000);

// Post-processing: subtle bloom makes item boxes, boost flames and stars glow.
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.4, 0.5, 0.85));
composer.addPass(new OutputPass());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// Lighting: warm sun + cool sky fill. The sun's shadow camera follows the player.
const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x6a8f5a, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d9, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -70;
sun.shadow.camera.right = 70;
sun.shadow.camera.top = 70;
sun.shadow.camera.bottom = -70;
sun.shadow.camera.far = 400;
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);

// Environment map so clearcoat paint, shells, and chrome pick up real reflections.
// Rendered once from a tiny stand-in scene (sky gradient + ground + sun disc).
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#3b7fd4');
  grad.addColorStop(0.5, '#9ecdf5');
  grad.addColorStop(0.55, '#dff0d0');
  grad.addColorStop(1, '#4c8a3f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const envTex = new THREE.CanvasTexture(c);
  envTex.colorSpace = THREE.SRGBColorSpace;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(100, 16, 12),
    new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide })
  );
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(9, 12, 8),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4.7, 4) })
  );
  sunDisc.position.set(-45, 65, 30);
  envScene.add(dome, sunDisc);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  scene.environmentIntensity = 0.5; // reflections without washing out albedo
  pmrem.dispose();
}

// ---------- world ----------

const track = new Track(scene);
const audio = new GameAudio();
const input = new Input(canvas);
const fx = new FX(scene);
const skids = new SkidMarks(scene);
const items = new ItemManager(scene, track, audio, fx);

let karts = [];
let aiDrivers = [];
let player = null;
let hud = null;

let state = 'select'; // select | countdown | race | finished
let raceTime = 0;
let countdown = 0;
let countdownStep = 4;
let resultsShown = false;

// ---------- character select ----------

const selectScreen = document.getElementById('select-screen');
const grid = document.getElementById('char-grid');
const startBtn = document.getElementById('start-btn');
const charDesc = document.getElementById('char-desc');
let selectedId = null;

function statBar(label, value) {
  return `<div class="stat"><span>${label}</span><div class="bar"><div style="width:${Math.round(value * 100)}%"></div></div></div>`;
}

for (const ch of CHARACTERS) {
  const card = document.createElement('button');
  card.className = 'char-card';
  card.dataset.id = ch.id;
  const hex = '#' + ch.color.toString(16).padStart(6, '0');
  card.innerHTML = `
    <div class="avatar" style="--c:${hex}"><div class="visor"></div></div>
    <div class="char-name" style="color:${hex}">${ch.name}</div>
    ${statBar('Speed', ch.speed)}
    ${statBar('Accel', ch.accel)}
    ${statBar('Turn', ch.handling)}
  `;
  card.addEventListener('click', () => {
    selectedId = ch.id;
    grid.querySelectorAll('.char-card').forEach(el => el.classList.toggle('selected', el === card));
    charDesc.textContent = `${ch.name} — ${ch.desc}`;
    startBtn.disabled = false;
  });
  grid.appendChild(card);
}

startBtn.addEventListener('click', () => {
  if (!selectedId) return;
  audio.init();
  startRace(selectedId);
});

document.getElementById('again-btn').addEventListener('click', () => window.location.reload());

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') {
    const muted = audio.toggleMute();
    hud?.toast(muted ? 'Sound off' : 'Sound on', 1200);
  }
});

// ---------- race setup ----------

function startRace(characterId) {
  selectScreen.classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');

  const playerChar = CHARACTERS.find(c => c.id === characterId);
  const roster = [playerChar, ...CHARACTERS.filter(c => c.id !== characterId)];

  karts = roster.map((ch, i) => new Kart(ch, track, { isPlayer: i === 0 }));
  player = karts[0];

  // Starting grid: staggered 2-wide rows just behind the line.
  karts.forEach((kart, i) => {
    const row = Math.floor(i / 2);
    const side = i % 2 === 0 ? -3 : 3;
    kart.placeOnGrid(track.N - 14 - row * 10, side);
    scene.add(kart.group);
  });

  aiDrivers = karts.slice(1).map(k => new AIDriver(k, track, items));
  hud = new HUD(track, karts);

  state = 'countdown';
  countdown = 3.8;
  countdownStep = 4;
  raceTime = 0;
  snapCamera();
}

// ---------- ranking ----------

function updateRanks() {
  const sorted = [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((k, i) => { k.rank = i + 1; });
}

// ---------- kart vs kart collisions ----------

const pushVec = new THREE.Vector3();
function resolveKartCollisions() {
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      pushVec.subVectors(b.pos, a.pos).setY(0);
      const d = pushVec.length();
      if (d > 2.1 || d === 0) continue;
      pushVec.normalize();
      // Star karts knock the other into a spin.
      if (a.starTimer > 0 && b.starTimer <= 0) b.applySpin();
      else if (b.starTimer > 0 && a.starTimer <= 0) a.applySpin();
      // Heavier kart shoves the lighter one.
      const total = a.mass + b.mass;
      const overlap = 2.1 - d;
      a.pos.addScaledVector(pushVec, -overlap * (b.mass / total));
      b.pos.addScaledVector(pushVec, overlap * (a.mass / total));
      const avg = (a.speed + b.speed) / 2;
      a.speed = a.speed * 0.7 + avg * 0.3;
      b.speed = b.speed * 0.7 + avg * 0.3;
    }
  }
}

// ---------- camera ----------

const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
function snapCamera() {
  const dir = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
  camPos.copy(player.pos).addScaledVector(dir, -9).add(new THREE.Vector3(0, 4.4, 0));
  camLook.copy(player.pos).addScaledVector(dir, 5).add(new THREE.Vector3(0, 1.2, 0));
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

function updateCamera(dt) {
  const dir = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
  const targetPos = player.pos.clone().addScaledVector(dir, -9).add(new THREE.Vector3(0, 4.4, 0));
  const targetLook = player.pos.clone().addScaledVector(dir, 5).add(new THREE.Vector3(0, 1.2, 0));
  const k = 1 - Math.exp(-7 * dt);
  camPos.lerp(targetPos, k);
  camLook.lerp(targetLook, k);
  camera.position.copy(camPos);
  camera.lookAt(camLook);

  // FOV kick on boost / star
  const targetFov = player.boostTimer > 0 ? 78 : player.starTimer > 0 ? 72 : 66;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
  camera.updateProjectionMatrix();

  // Keep the sun's shadow frustum centred on the action.
  sun.position.copy(player.pos).add(new THREE.Vector3(-60, 110, 40));
  sun.target.position.copy(player.pos);
}

// ---------- countdown / results ----------

const countdownEl = document.getElementById('countdown');

function updateCountdown(dt) {
  countdown -= dt;
  const step = Math.ceil(countdown);
  if (step < countdownStep) {
    countdownStep = step;
    if (step > 0) {
      countdownEl.textContent = String(step);
      countdownEl.classList.remove('go');
      audio.countdownTick(false);
    } else {
      countdownEl.textContent = 'GO!';
      countdownEl.classList.add('go');
      audio.countdownTick(true);
      for (const k of karts) k.controlsEnabled = true;
      state = 'race';
      setTimeout(() => { countdownEl.textContent = ''; }, 900);
    }
  }
  if (step > 0) countdownEl.textContent = String(step);
}

function showResults() {
  const list = document.getElementById('results-list');
  const sorted = [...karts].sort((a, b) => a.rank - b.rank);
  list.innerHTML = sorted.map(k => {
    const hex = '#' + k.character.color.toString(16).padStart(6, '0');
    const time = k.finished
      ? `${String(Math.floor(k.finishTime / 60)).padStart(2, '0')}:${String(Math.floor(k.finishTime % 60)).padStart(2, '0')}.${String(Math.floor((k.finishTime % 1) * 100)).padStart(2, '0')}`
      : 'still racing…';
    return `<div class="result-row ${k.isPlayer ? 'me' : ''}">
      <span class="pos">${ORDINALS[k.rank - 1]}</span>
      <span class="dot" style="background:${hex}"></span>
      <span class="name">${k.character.name}${k.isPlayer ? ' (you)' : ''}</span>
      <span class="time">${time}</span>
    </div>`;
  }).join('');
  document.getElementById('results-title').textContent =
    player.rank === 1 ? '🏆 Victory!' : `${ORDINALS[player.rank - 1]} place`;
  document.getElementById('results').classList.remove('hidden');
}

// ---------- item events ----------

function onItemEvent(type, kart) {
  if (!hud) return;
  if (type === 'pickup' && kart.isPlayer) hud.toast(`${ITEM_INFO[kart.item].icon} ${ITEM_INFO[kart.item].label}!`, 1500);
  if (type === 'lightning' && !kart.isPlayer) hud.toast('⚡ Zapped by lightning!');
  if ((type === 'shellHit' || type === 'bananaHit') && kart.isPlayer) hud.toast(type === 'shellHit' ? '💥 Shell hit!' : '🍌 Slipped!');
}

// ---------- main loop ----------

let lastTime = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (state === 'select') {
    composer.render();
    return;
  }

  if (state === 'countdown') updateCountdown(dt);
  if (state === 'race' || state === 'finished') raceTime += dt;

  // Player controls (window.__autopilot is a demo/test mode that self-drives)
  if (window.__autopilot && state !== 'select') {
    player.steer = autoSteer(player);
    player.throttle = 1;
    if (player.item && Math.random() < 0.02) items.use(player, karts, onItemEvent);
  } else {
    player.steer = input.steer;
    player.throttle = input.throttle;
    player.driftInput = input.drift;
  }
  if (input.consumeUseItem() && state === 'race' && !player.finished) {
    items.use(player, karts, onItemEvent);
  }

  // AI
  for (const ai of aiDrivers) {
    ai.update(dt, player, karts, (k) => items.use(k, karts, onItemEvent));
  }

  // Physics
  for (const kart of karts) kart.update(dt);
  resolveKartCollisions();
  items.update(dt, karts, onItemEvent);
  fx.update(dt);
  updateRanks();

  // Drift feedback: skid marks + charge-colored sparks + mini-turbo payoff
  for (const kart of karts) {
    if (kart.drifting || kart.spinTimer > 0) skids.emit(kart);
    else skids.break(kart);
  }
  if (player.drifting && player.driftStage > 0 && Math.random() < 0.7) {
    const colors = player.driftStage === 2 ? [0xffb74d, 0xff5722] : [0x40c4ff, 0xb3e5fc];
    for (const side of [-1, 1]) {
      fx.burst(player.wheelWorld(side).setY(0.15), colors[0], colors[1], 3, { life: 0.35, size: 0.24, speed: 0.4 });
    }
  }
  if (player.justMiniTurbo) {
    audio.boost();
    hud.toast(player.justMiniTurbo === 2 ? '🔥 Super mini-turbo!' : '💨 Mini-turbo!', 1200);
  }

  // Finish detection
  for (const kart of karts) {
    if (!kart.finished && kart.progress >= TOTAL_LAPS * track.length) {
      kart.finished = true;
      kart.finishTime = raceTime;
      if (kart.isPlayer) {
        state = 'finished';
        hud.toast(kart.rank === 1 ? '🏁 You win!' : '🏁 Finished!');
      }
    }
    // Simple auto-pilot for karts that already finished (they cruise the track).
    if (kart.finished && !kart.isPlayer) continue;
    if (kart.finished && kart.isPlayer) { kart.throttle = 0.3; kart.steer = autoSteer(kart); }
  }

  if (state === 'finished' && !resultsShown) {
    resultsShown = true;
    setTimeout(showResults, 1600);
  }

  updateCamera(dt);
  hud.update(dt, player, state === 'countdown' ? 0 : raceTime, TOTAL_LAPS);
  audio.setEngine(Math.abs(player.speed) / (player.maxSpeedBase * 1.45));

  composer.render();
}

// Gentle centreline follower used once the player has finished.
function autoSteer(kart) {
  const s = track.sample(kart.trackIndex + 18);
  const desired = Math.atan2(s.pos.x - kart.pos.x, s.pos.z - kart.pos.z);
  let dh = desired - kart.heading;
  while (dh > Math.PI) dh -= Math.PI * 2;
  while (dh < -Math.PI) dh += Math.PI * 2;
  return Math.max(-1, Math.min(1, -dh * 2));
}

// Idle camera over the track while on the select screen.
camera.position.set(60, 60, -60);
camera.lookAt(20, 0, 70);

requestAnimationFrame(frame);

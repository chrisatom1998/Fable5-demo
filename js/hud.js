import { ITEM_INFO } from './items.js';

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];

export class HUD {
  constructor(track, karts) {
    this.track = track;
    this.karts = karts;
    this.el = {
      root: document.getElementById('hud'),
      position: document.getElementById('hud-position'),
      lap: document.getElementById('hud-lap'),
      timer: document.getElementById('hud-timer'),
      item: document.getElementById('hud-item'),
      speedFill: document.getElementById('hud-speed-fill'),
      speedText: document.getElementById('hud-speed-text'),
      wrongWay: document.getElementById('hud-wrong-way'),
      toast: document.getElementById('hud-toast'),
      minimap: document.getElementById('minimap'),
    };
    this.toastTimer = 0;
    this._setupMinimap();
  }

  _setupMinimap() {
    const c = this.el.minimap;
    const ctx = c.getContext('2d');
    // Track bounding box -> canvas transform
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of this.track.samples) {
      minX = Math.min(minX, s.pos.x); maxX = Math.max(maxX, s.pos.x);
      minZ = Math.min(minZ, s.pos.z); maxZ = Math.max(maxZ, s.pos.z);
    }
    const pad = 14;
    const sx = (c.width - pad * 2) / (maxX - minX);
    const sz = (c.height - pad * 2) / (maxZ - minZ);
    const scale = Math.min(sx, sz);
    this.mapPoint = (p) => [
      pad + (p.x - minX) * scale,
      c.height - (pad + (p.z - minZ) * scale),
    ];
    // Pre-render the track path once.
    const path = document.createElement('canvas');
    path.width = c.width; path.height = c.height;
    const pctx = path.getContext('2d');
    pctx.beginPath();
    this.track.samples.forEach((s, i) => {
      const [x, y] = this.mapPoint(s.pos);
      i === 0 ? pctx.moveTo(x, y) : pctx.lineTo(x, y);
    });
    pctx.closePath();
    pctx.lineWidth = 9;
    pctx.strokeStyle = 'rgba(255,255,255,0.85)';
    pctx.stroke();
    pctx.lineWidth = 5;
    pctx.strokeStyle = 'rgba(40,40,48,0.9)';
    pctx.stroke();
    // Start line marker
    const s0 = this.track.sample(0);
    const [x0, y0] = this.mapPoint(s0.pos);
    pctx.fillStyle = '#fff';
    pctx.fillRect(x0 - 4, y0 - 4, 8, 8);
    this.pathCanvas = path;
    this.mapCtx = ctx;
  }

  toast(msg, ms = 2200) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    this.toastTimer = ms / 1000;
  }

  update(dt, player, raceTime, totalLaps) {
    this.el.position.textContent = ORDINALS[player.rank - 1] ?? `${player.rank}th`;
    this.el.lap.textContent = `LAP ${Math.min(player.lap, totalLaps)}/${totalLaps}`;

    const t = Math.max(0, raceTime);
    const m = Math.floor(t / 60), s = Math.floor(t % 60), cs = Math.floor((t % 1) * 100);
    this.el.timer.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;

    if (player.item) {
      const info = ITEM_INFO[player.item];
      const charge = player.item === 'triple' && player.tripleCharges < 3 ? ` ×${player.tripleCharges}` : '';
      this.el.item.textContent = info.icon + charge;
      this.el.item.title = info.label;
      this.el.item.classList.add('has-item');
    } else {
      this.el.item.textContent = '·';
      this.el.item.classList.remove('has-item');
    }

    const kmh = Math.max(0, player.speed) * 3.6;
    this.el.speedFill.style.width = `${Math.min(100, (player.speed / (player.maxSpeedBase * 1.45)) * 100)}%`;
    this.el.speedText.textContent = `${Math.round(kmh)} km/h`;

    // Wrong-way detection
    const tan = this.track.sample(player.trackIndex).tan;
    const facing = Math.sin(player.heading) * tan.x + Math.cos(player.heading) * tan.z;
    this.el.wrongWay.classList.toggle('show', facing < -0.2 && player.speed > 4);

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
    }

    // Minimap
    const ctx = this.mapCtx;
    ctx.clearRect(0, 0, this.el.minimap.width, this.el.minimap.height);
    ctx.drawImage(this.pathCanvas, 0, 0);
    for (const kart of this.karts) {
      const [x, y] = this.mapPoint(kart.pos);
      ctx.beginPath();
      ctx.arc(x, y, kart.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#' + kart.character.color.toString(16).padStart(6, '0');
      ctx.fill();
      ctx.lineWidth = kart.isPlayer ? 2.5 : 1.5;
      ctx.strokeStyle = kart.isPlayer ? '#fff' : 'rgba(0,0,0,0.6)';
      ctx.stroke();
    }
  }
}

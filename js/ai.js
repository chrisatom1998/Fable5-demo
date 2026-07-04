import { ROAD_HALF_WIDTH } from './track.js';

// Spline-follower AI with per-driver skill, lane preference, curvature-aware
// braking, hazard dodging, light rubber-banding, and item usage.
export class AIDriver {
  constructor(kart, track, items) {
    this.kart = kart;
    this.track = track;
    this.items = items;
    this.skill = 0.86 + Math.random() * 0.12;        // multiplies corner speed + top speed
    this.lane = (Math.random() * 2 - 1) * 4;         // preferred lateral offset
    this.laneTimer = 3 + Math.random() * 5;
    this.itemDelay = 0;
    this.rubberBand = 1;
  }

  update(dt, player, karts, onUseItem) {
    const kart = this.kart;
    const track = this.track;

    // Drift the preferred lane every few seconds so the pack doesn't ride a single file.
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.laneTimer = 3 + Math.random() * 5;
      this.lane = (Math.random() * 2 - 1) * 4.5;
    }

    // Rubber-banding keeps the race close either way.
    const gap = player.progress - kart.progress; // >0 means AI is behind the player
    const target = gap > 80 ? 1.1 : gap < -80 ? 0.92 : 1;
    this.rubberBand += (target - this.rubberBand) * Math.min(1, dt * 0.5);

    // Look ahead along the spline, further when moving fast.
    const lookahead = 14 + Math.floor(kart.speed * 0.65);
    const aheadIdx = kart.trackIndex + lookahead;
    const s = track.sample(aheadIdx);
    let lane = this.lane;

    // Dodge the nearest hazard ahead by shifting the aim lane.
    for (const hz of this.items.hazards) {
      const dx = hz.x - kart.pos.x, dz = hz.z - kart.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 20 * 20) {
        const hzIdx = track.nearestIndex(hz, kart.trackIndex);
        const rel = ((hzIdx - kart.trackIndex) % track.N + track.N) % track.N;
        if (rel < 40) {
          const hzLat = track.lateralAt(hz, hzIdx);
          if (Math.abs(hzLat - lane) < 3) lane = hzLat > 0 ? hzLat - 4 : hzLat + 4;
        }
      }
    }
    lane = Math.max(-ROAD_HALF_WIDTH + 1.5, Math.min(ROAD_HALF_WIDTH - 1.5, lane));

    const aim = s.pos.clone().addScaledVector(s.normal, lane);

    // Steer toward the aim point.
    const desired = Math.atan2(aim.x - kart.pos.x, aim.z - kart.pos.z);
    let dh = desired - kart.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    kart.steer = Math.max(-1, Math.min(1, -dh * 2.2));

    // Corner speed limit from upcoming curvature.
    let maxCurv = 0;
    for (let j = 8; j <= lookahead + 16; j += 6) {
      maxCurv = Math.max(maxCurv, track.sample(kart.trackIndex + j).curvature);
    }
    const cornerSpeed = Math.max(13, 40 * (1 - maxCurv * 26)) * this.skill * this.rubberBand;
    kart.throttle = kart.speed > cornerSpeed ? -0.5 : 1;
    if (kart.boostTimer > 0 || kart.starTimer > 0) kart.throttle = 1;

    // Items: hold briefly, then use with a bit of judgement.
    if (kart.item) {
      this.itemDelay += dt;
      if (this.itemDelay > 1 + Math.random() * 2) {
        const it = kart.item;
        const onStraight = maxCurv < 0.012;
        if (it === 'banana' || it === 'star' || it === 'lightning' ||
            ((it === 'mushroom' || it === 'triple') && onStraight) ||
            ((it === 'green' || it === 'red') && Math.abs(kart.steer) < 0.5)) {
          onUseItem(kart);
          this.itemDelay = 0;
        }
      }
    } else {
      this.itemDelay = 0;
    }
  }
}

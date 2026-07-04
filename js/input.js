// Keyboard + mouse-drag input.
// Keyboard: W/Up = accelerate, S/Down = brake/reverse, A/D or Left/Right = steer,
// Space/Enter = use item. Mouse: hold and drag horizontally to steer.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseSteer = 0;      // -1..1 while dragging
    this.dragging = false;
    this.dragStartX = 0;
    this.useItemPressed = false; // edge-triggered, consumed by game loop

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'Enter') {
        this.useItemPressed = true;
        e.preventDefault();
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.mouseSteer = 0;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      // 140px of horizontal drag = full lock
      this.mouseSteer = Math.max(-1, Math.min(1, (e.clientX - this.dragStartX) / 140));
    });
    const endDrag = () => { this.dragging = false; this.mouseSteer = 0; };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  get steer() {
    let s = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    // Keyboard wins if pressed; otherwise mouse drag steers.
    if (s === 0 && this.dragging) s = this.mouseSteer;
    return s;
  }

  get drift() {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  get throttle() {
    let t = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) t += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) t -= 1;
    return t;
  }

  consumeUseItem() {
    const v = this.useItemPressed;
    this.useItemPressed = false;
    return v;
  }
}

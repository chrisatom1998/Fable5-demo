// The playable roster. Stats are 0..1 and mapped onto physics values in kart.js.
export const CHARACTERS = [
  {
    id: 'dash', name: 'Dash', color: 0xe53935, accent: 0xffe082, skin: 0xffcc99,
    speed: 0.75, accel: 0.65, handling: 0.60, weight: 0.60,
    desc: 'The all-round ace. Solid everywhere, weak nowhere.',
  },
  {
    id: 'zippy', name: 'Zippy', color: 0xfdd835, accent: 0x5d4037, skin: 0xffe0b2,
    speed: 0.55, accel: 0.95, handling: 0.80, weight: 0.25,
    desc: 'Featherweight rocket. Instant acceleration, easy to shove around.',
  },
  {
    id: 'bruiser', name: 'Bruiser', color: 0x43a047, accent: 0x263238, skin: 0xd7a06c,
    speed: 0.95, accel: 0.35, handling: 0.40, weight: 0.95,
    desc: 'A freight train. Monster top speed once he finally gets there.',
  },
  {
    id: 'coco', name: 'Coco', color: 0xff8f00, accent: 0x4e342e, skin: 0x8d5524,
    speed: 0.65, accel: 0.70, handling: 0.70, weight: 0.45,
    desc: 'Smooth operator. Quick off the line and calm in traffic.',
  },
  {
    id: 'frost', name: 'Frost', color: 0x29b6f6, accent: 0xe1f5fe, skin: 0xf5e0d0,
    speed: 0.60, accel: 0.60, handling: 0.95, weight: 0.40,
    desc: 'Corner surgeon. Turns like the kart is on rails.',
  },
  {
    id: 'shadow', name: 'Shadow', color: 0x7e57c2, accent: 0x1a1a1a, skin: 0xc9a385,
    speed: 0.85, accel: 0.50, handling: 0.55, weight: 0.70,
    desc: 'Fast and heavy. Hard to pass, harder to catch.',
  },
  {
    id: 'rosie', name: 'Rosie', color: 0xec407a, accent: 0xfce4ec, skin: 0xffd7b3,
    speed: 0.70, accel: 0.75, handling: 0.65, weight: 0.50,
    desc: 'Light, lively, and always in the fight for the podium.',
  },
];

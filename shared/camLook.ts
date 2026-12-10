// The colour maths of the ACCESS CAM film look ("Superia"), shared so the
// preview on the phone and the posted shot come out the same.

export const SHADOW_LIFT = 0.06;
export const CLARITY = 0.2;
export const HALATION = 0.35;
export const GRAIN = 19;
export const VIGNETTE = 0.32;

export type Rgb = [number, number, number];

export const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const sCurve = (v: number, k: number) => clamp(v + k * (v * v * (3 - 2 * v) - v));
/** Eases bright areas toward white so faces don't turn into hot spots. */
const shoulder = (v: number, from: number) => (v <= from ? v : from + (1 - from) * (1 - Math.exp(-(v - from) / (1 - from))));

function toHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function fromHsl([h, s, l]: Rgb): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [clamp(r + m), clamp(g + m), clamp(b + m)];
}

/** Change only one family of colours; near-white things are left alone. */
function tune(c: Rgb, centre: number, width: number, { shift = 0, saturate = 1, light = 0, from = 0.04 }): Rgb {
  const [h, s, l] = toHsl(c);
  const distance = Math.abs(((h - centre + 540) % 360) - 180);
  const weight = smooth(width, width * 0.4, distance) * smooth(from, from + 0.25, s) * (1 - smooth(0.82, 0.97, l));
  if (!weight) return c;
  return fromHsl([(h + shift * weight + 360) % 360, clamp(s * mix(1, saturate, weight)), clamp(l + light * weight)]);
}

export function grade(input: Rgb): Rgb {
  let c = input.map((v) => shoulder(sCurve(clamp((v - 0.02) / 0.97), 0.36), 0.76)) as Rgb;
  c = tune(c, 100, 70, { shift: 28, saturate: 0.9, light: -0.02 }); // greens
  c = tune(c, 215, 60, { shift: -20, saturate: 0.95, from: 0.2 }); // sky
  c = tune(c, 0, 25, { saturate: 1.15 }); // reds
  const y = luma(...c);
  const shadow = (1 - y) ** 2;
  const highlight = y ** 2;
  const shadowTint = [-0.045, 0.028, 0.022];
  const highlightTint = [0.028, 0.006, -0.022];
  const black = [0.04, 0.055, 0.058];
  const white = [0.985, 0.975, 0.945];
  return c.map((v, i) =>
    mix(black[i], white[i], clamp(v + shadowTint[i] * shadow + highlightTint[i] * highlight * (1 - v * 0.4))),
  ) as Rgb;
}

export const STEPS = 33;
let table: Float32Array | undefined;

/** grade() for an even grid of colours, built the first time it's needed. */
export function gradeTable() {
  if (table) return table;
  table = new Float32Array(STEPS ** 3 * 3);
  for (let b = 0, i = 0; b < STEPS; b++) {
    for (let g = 0; g < STEPS; g++) {
      for (let r = 0; r < STEPS; r++, i += 3) {
        const out = grade([r / (STEPS - 1), g / (STEPS - 1), b / (STEPS - 1)]);
        for (let k = 0; k < 3; k++) table[i + k] = clamp(out[k]) * 255;
      }
    }
  }
  return table;
}

/** Gentle correction of the room's colour cast, judged from the mid-tones. */
export function colourCast(rgb: ArrayLike<number>, channels = 3): Rgb {
  const sum = [0, 0, 0];
  for (let i = 0; i < rgb.length; i += channels) {
    const y = luma(rgb[i], rgb[i + 1], rgb[i + 2]);
    if (y > 30 && y < 225) for (let k = 0; k < 3; k++) sum[k] += rgb[i + k];
  }
  const grey = (sum[0] + sum[1] + sum[2]) / 3;
  if (!grey) return [1, 1, 1];
  // Keeps a little warmth: a fully neutral party photo looks lifeless
  return sum.map((v, k) => Math.max(0.85, Math.min(1.18, mix(1, (grey / v) * [1.035, 1, 0.965][k], 0.65)))) as Rgb;
}

export const darkening = (x: number, y: number, width: number, height: number) =>
  VIGNETTE * smooth(0.35, 1.15, Math.hypot((x / width - 0.5) * 1.15, y / height - 0.5) / 0.76);

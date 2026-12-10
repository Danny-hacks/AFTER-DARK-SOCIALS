// The ACCESS CAM film look ("Superia"): 90s film with cool green shadows.
// The colour maths is worked out once into a lookup table; photos read it here
// and videos hand the same maths to ffmpeg.
import sharp from "sharp";

const SHADOW_LIFT = 0.06;
const CLARITY = 0.2;
const HALATION = 0.35;
const GRAIN = 19;
const VIGNETTE = 0.32;

type Rgb = [number, number, number];

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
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

function grade(input: Rgb): Rgb {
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

const STEPS = 33;
let table: Float32Array | undefined;

/** grade() for an even grid of colours, built the first time it's needed. */
function gradeTable() {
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
export function colourCast(rgb: Buffer): Rgb {
  const sum = [0, 0, 0];
  for (let i = 0; i < rgb.length; i += 3) {
    const y = luma(rgb[i], rgb[i + 1], rgb[i + 2]);
    if (y > 30 && y < 225) for (let k = 0; k < 3; k++) sum[k] += rgb[i + k];
  }
  const grey = (sum[0] + sum[1] + sum[2]) / 3;
  if (!grey) return [1, 1, 1];
  // Keeps a little warmth: a fully neutral party photo looks lifeless
  return sum.map((v, k) => Math.max(0.85, Math.min(1.18, mix(1, (grey / v) * [1.035, 1, 0.965][k], 0.65)))) as Rgb;
}

const darkening = (x: number, y: number, width: number, height: number) =>
  VIGNETTE * smooth(0.35, 1.15, Math.hypot((x / width - 0.5) * 1.15, y / height - 0.5) / 0.76);

/** Apply the look to a photo. Takes and returns an encoded image of the same size. */
export async function filterPhoto(input: Buffer): Promise<Buffer> {
  const { data: src, info } = await sharp(input).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const raw = { raw: { width, height, channels: 3 as const } };
  const scale = width / 810; // blur sizes were designed at this width

  // A very blurred copy, for local contrast and lifting shadows evenly
  const soft = await sharp(src, raw).blur(28 * scale).raw().toBuffer();
  const cast = colourCast(src);
  const data = Buffer.alloc(src.length);
  const lut = gradeTable();
  const top = STEPS - 1;
  const DG = STEPS * 3;
  const DB = STEPS * STEPS * 3;
  for (let i = 0; i < src.length; i += 3) {
    const r = src[i] / 255;
    const g = src[i + 1] / 255;
    const b = src[i + 2] / 255;
    const y = luma(r, g, b);
    const around = luma(soft[i] / 255, soft[i + 1] / 255, soft[i + 2] / 255);
    const change = SHADOW_LIFT * (1 - smooth(0, 0.55, around)) + CLARITY * (y - around) * (1 - Math.abs(y - 0.5));
    // Blend the eight table entries around this colour
    const x = clamp((r + change) * cast[0]) * top;
    const z = clamp((g + change) * cast[1]) * top;
    const w = clamp((b + change) * cast[2]) * top;
    const x0 = Math.min(top - 1, x | 0);
    const z0 = Math.min(top - 1, z | 0);
    const w0 = Math.min(top - 1, w | 0);
    const fx = x - x0;
    const fz = z - z0;
    const fw = w - w0;
    const base = x0 * 3 + z0 * DG + w0 * DB;
    for (let k = 0; k < 3; k++) {
      const p = base + k;
      const near = mix(mix(lut[p], lut[p + 3], fx), mix(lut[p + DG], lut[p + DG + 3], fx), fz);
      const far = mix(mix(lut[p + DB], lut[p + DB + 3], fx), mix(lut[p + DB + DG], lut[p + DB + DG + 3], fx), fz);
      data[i + k] = Math.round(mix(near, far, fw));
    }
  }

  // Film's orange-red bleed around the brightest spots
  const bleed = await sharp(data, raw).linear(2.4, -380).blur(9 * scale).raw().toBuffer();

  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 3) {
      const glow = ((bleed[i] + bleed[i + 1] + bleed[i + 2]) / 3) * HALATION;
      const shade = 1 - darkening(x, y, width, height);
      const grain = (random() + random() - 1) * GRAIN;
      // Buffers clip below 0 badly, so clamp by hand
      const red = (255 - ((255 - data[i]) * (255 - Math.min(255, glow))) / 255) * shade + grain;
      const green = (255 - ((255 - data[i + 1]) * (255 - glow * 0.35)) / 255) * shade + grain;
      const blue = (255 - ((255 - data[i + 2]) * (255 - glow * 0.1)) / 255) * shade + grain;
      data[i] = red < 0 ? 0 : red > 255 ? 255 : red;
      data[i + 1] = green < 0 ? 0 : green > 255 ? 255 : green;
      data[i + 2] = blue < 0 ? 0 : blue > 255 ? 255 : blue;
    }
  }
  return sharp(data, raw).png({ compressionLevel: 1 }).toBuffer();
}

/** The look as a .cube lookup table, corrected for this clip's colour cast. */
export function filterCube(cast: Rgb): string {
  const size = 33;
  const lines = [`LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const c = [r, g, b].map((v) => v / (size - 1));
        const lift = SHADOW_LIFT * (1 - smooth(0, 0.55, luma(c[0], c[1], c[2])));
        const out = grade(c.map((v, k) => clamp((v + lift) * cast[k])) as Rgb);
        lines.push(out.map((v) => clamp(v).toFixed(5)).join(" "));
      }
    }
  }
  return lines.join("\n");
}

/** The darkened corners as a see-through image, to lay over video under the frame. */
export async function vignetteLayer(width: number, height: number): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) data[i + 3] = Math.round(darkening(x, y, width, height) * 255);
  }
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

// The ACCESS CAM film look ("Superia"): 90s film with cool green shadows.
// Photos read the shared colour table here; videos hand the same maths to ffmpeg.
import sharp from "sharp";
import {
  CLARITY, GRAIN, HALATION, SHADOW_LIFT, STEPS,
  clamp, colourCast, darkening, grade, gradeTable, luma, mix, smooth, type Rgb,
} from "@shared/camLook";

export { colourCast };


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

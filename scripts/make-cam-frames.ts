// Turns the designer's JPEG frames (artwork on solid black) into the
// transparent PNG overlays ACCESS CAM draws on top of photos.
// Run: npx tsx scripts/make-cam-frames.ts <9x16.jpeg> <3x4.jpeg>
import sharp from "sharp";
import { mkdirSync } from "fs";

// line: the glowing rounded rectangle, in output pixels
const SPECS = [
  { out: "frame-9x16.png", width: 1080, height: 1920, line: { left: 39.5, top: 39, right: 1041.5, bottom: 1881, radius: 34 } },
  { out: "frame-3x4.png", width: 1080, height: 1440, line: { left: 39.5, top: 39.5, right: 1042, bottom: 1402, radius: 34 } },
];

async function convert(input: string, spec: (typeof SPECS)[number]) {
  const { width, height, line } = spec;
  const rgb = await sharp(input).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const rgba = Buffer.alloc(width * height * 4);
  const cx = (line.left + line.right) / 2;
  const cy = (line.top + line.bottom) / 2;
  const hw = (line.right - line.left) / 2 - line.radius;
  const hh = (line.bottom - line.top) / 2 - line.radius;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      // Signed distance to the line: negative inside, positive outside
      const qx = Math.abs(x + 0.5 - cx) - hw;
      const qy = Math.abs(y + 0.5 - cy) - hh;
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - line.radius;

      // Inside, brightness becomes opacity (black = see-through). The line
      // itself and everything outside it stays solid.
      const brightness = Math.max(r, g, b);
      const lit = Math.min(1, (Math.max(0, brightness - 10) / 245) * 1.12);
      const solid = Math.min(1, Math.max(0, (d + 9) / 5));
      // Soft dark fade behind the bottom lettering (as in the mockups) so it
      // stays readable on bright photos.
      const fade = 0.72 * Math.max(0, (y / height - 0.74) / 0.26) ** 0.8;
      const art = lit + (1 - lit) * solid;
      const alpha = art + (1 - art) * Math.min(0.72, fade);

      // Over black the result must look like the original, so brighten the
      // colour by as much as the opacity was reduced.
      const k = alpha > 0 ? 1 / alpha : 0;
      rgba[i * 4] = Math.min(255, Math.round(r * k));
      rgba[i * 4 + 1] = Math.min(255, Math.round(g * k));
      rgba[i * 4 + 2] = Math.min(255, Math.round(b * k));
      rgba[i * 4 + 3] = Math.round(alpha * 255);
    }
  }
  await sharp(rgba, { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toFile(`server/assets/cam/${spec.out}`);
  console.log("wrote", spec.out);
}

async function main() {
  const inputs = process.argv.slice(2);
  if (inputs.length !== 2) throw new Error("Pass the 9:16 and 3:4 JPEGs");
  mkdirSync("server/assets/cam", { recursive: true });
  for (let i = 0; i < 2; i++) await convert(inputs[i], SPECS[i]);
}

main();

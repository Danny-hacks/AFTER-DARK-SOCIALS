// ACCESS CAM video: adds the frame with ffmpeg and keeps an unframed original.
import { spawn } from "child_process";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import ffmpegPath from "ffmpeg-static";
import sharp from "sharp";
import { CAM_MAX_VIDEO_SECONDS, type CamRatio } from "@shared/cam";
import { colourCast, filterCube, vignetteLayer } from "./camFilter";

// 720 wide keeps a 30 s clip quick to process and light to watch on phones
const OUTPUT = { "9x16": { width: 720, height: 1280 }, "3x4": { width: 720, height: 960 } };

const CONTAINERS: Record<string, { ext: string; type: string }> = {
  "video/mp4": { ext: "mp4", type: "video/mp4" },
  "video/quicktime": { ext: "mov", type: "video/quicktime" },
  "video/webm": { ext: "webm", type: "video/webm" },
};

function ffmpeg(args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath as unknown as string, ["-hide_banner", "-nostdin", "-y", ...args], { cwd });
    let log = "";
    child.stderr.on("data", (chunk) => (log = (log + chunk).slice(-20_000)));
    const timer = setTimeout(() => child.kill("SIGKILL"), 4 * 60 * 1000);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(log);
      else reject(new Error(`ffmpeg exited with ${code}: ${log.slice(-1500)}`));
    });
  });
}

export class UnreadableVideo extends Error {}

export async function processVideo(opts: {
  download: (destination: string) => Promise<unknown>;
  contentType: string;
  frame: Buffer;
  ratio: CamRatio;
  mirrored: boolean;
  filtered: boolean;
}) {
  const container = CONTAINERS[opts.contentType.split(";")[0].trim()] ?? CONTAINERS["video/mp4"];
  const dir = await mkdtemp(path.join(tmpdir(), "cam-"));
  try {
    const input = path.join(dir, `in.${container.ext}`);
    await opts.download(input);

    const { width, height } = OUTPUT[opts.ratio];
    const framePath = path.join(dir, "frame.png");
    const frame = await sharp(opts.frame).resize(width, height, { fit: "fill" }).png().toBuffer();
    // The film look: a colour table and grain on the footage, darkened corners under the frame
    let look = "";
    if (opts.filtered) {
      const sample = path.join(dir, "sample.png");
      await ffmpeg(["-i", input, "-frames:v", "1", "-vf", "scale=320:-2", sample]).catch(() => {
        throw new UnreadableVideo("We couldn't read that video");
      });
      const pixels = await sharp(sample).removeAlpha().raw().toBuffer();
      await writeFile(path.join(dir, "look.cube"), filterCube(colourCast(pixels)));
      look = ",lut3d=file=look.cube,noise=alls=7:allf=t+u";
    }
    await writeFile(
      framePath,
      opts.filtered
        ? await sharp(await vignetteLayer(width, height)).composite([{ input: frame }]).png().toBuffer()
        : frame,
    );

    const framed = path.join(dir, "framed.mp4");
    const filter =
      `[0:v]${opts.mirrored ? "hflip," : ""}scale=${width}:${height}:force_original_aspect_ratio=increase,` +
      `crop=${width}:${height},setsar=1,fps=30${look}[v];[v][1:v]overlay=0:0,format=yuv420p[out]`;
    let log: string;
    try {
      log = await ffmpeg([
        "-i", input, "-i", framePath,
        "-filter_complex", filter,
        "-map", "[out]", "-map", "0:a:0?",
        "-t", String(CAM_MAX_VIDEO_SECONDS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-maxrate", "4M", "-bufsize", "8M",
        "-c:a", "aac", "-b:a", "128k",
        "-map_metadata", "-1", "-movflags", "+faststart",
        framed,
      ], dir); // run inside the temp folder so the colour table needs no path
    } catch (e) {
      console.error("ACCESS CAM video conversion failed:", e);
      throw new UnreadableVideo("We couldn't read that video");
    }

    // Size of the guest's video as it plays (phones often store it sideways)
    const source = /Video:.*?,\s(\d{2,5})x(\d{2,5})/.exec(log);
    const sideways = /rotation of -?(90|270)(\.0+)? degrees/.test(log);
    let [w, h] = source ? [Number(source[1]), Number(source[2])] : [width, height];
    if (sideways) [w, h] = [h, w];

    // The original is copied without re-encoding; only location and other tags are dropped
    let original = path.join(dir, `original.${container.ext}`);
    try {
      await ffmpeg(["-i", input, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-map_metadata", "-1", original]);
    } catch (e) {
      console.error("ACCESS CAM kept the video as uploaded:", e);
      original = input;
    }

    const poster = path.join(dir, "poster.jpg");
    await ffmpeg(["-i", framed, "-frames:v", "1", "-q:v", "3", poster]);

    return {
      original: await readFile(original),
      originalExt: container.ext,
      originalType: container.type,
      display: await readFile(framed),
      thumb: await sharp(poster).resize({ width: 400 }).jpeg({ quality: 78 }).toBuffer(),
      width: w,
      height: h,
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Draws the film filter over the camera and the shot preview, using the same
// colour maths as the server, so what guests see is what gets posted.
import { useEffect, useRef, type RefObject } from "react";
import { CLARITY, GRAIN, HALATION, SHADOW_LIFT, STEPS, VIGNETTE, colourCast, gradeTable } from "@shared/camLook";

const WIDTH = 720;
const HEIGHT = 960;

const VERTEX = `
attribute vec2 corner;
varying vec2 at;
void main() {
  at = corner;
  gl_Position = vec4(corner.x * 2.0 - 1.0, 1.0 - corner.y * 2.0, 0.0, 1.0);
}`;

// The same steps as filterPhoto on the server
const FRAGMENT = `
precision highp float;
varying vec2 at;
uniform sampler2D picture, soft, glowSource, table;
uniform vec3 balance;
uniform float seed;
const float N = ${STEPS}.0;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 graded(vec3 c) {
  float blue = c.b * (N - 1.0);
  float low = min(floor(blue), N - 2.0);
  vec2 inSlice = vec2((c.r * (N - 1.0) + 0.5) / (N * N), (c.g * (N - 1.0) + 0.5) / N);
  vec3 a = texture2D(table, inSlice + vec2(low / N, 0.0)).rgb;
  vec3 b = texture2D(table, inSlice + vec2((low + 1.0) / N, 0.0)).rgb;
  return mix(a, b, blue - low);
}

float random(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec3 c = texture2D(picture, at).rgb;
  float y = luma(c);
  float around = luma(texture2D(soft, at).rgb);
  float change = ${SHADOW_LIFT} * (1.0 - smoothstep(0.0, 0.55, around))
    + ${CLARITY} * (y - around) * (1.0 - abs(y - 0.5));
  vec3 colour = graded(clamp((c + change) * balance, 0.0, 1.0));

  vec3 bright = clamp(graded(clamp(texture2D(glowSource, at).rgb * balance, 0.0, 1.0)) * 2.4 - 380.0 / 255.0, 0.0, 1.0);
  float glow = (bright.r + bright.g + bright.b) / 3.0 * ${HALATION};
  colour = 1.0 - (1.0 - colour) * (1.0 - glow * vec3(1.0, 0.35, 0.1));

  float edge = length(vec2((at.x - 0.5) * 1.15, at.y - 0.5)) / 0.76;
  colour *= 1.0 - ${VIGNETTE} * smoothstep(0.35, 1.15, edge);

  vec2 pixel = gl_FragCoord.xy;
  colour += (random(pixel + seed) + random(pixel * 1.37 + seed + 19.1) - 1.0) * ${GRAIN}.0 / 255.0;
  gl_FragColor = vec4(colour, 1.0);
}`;

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { antialias: false });
  if (!gl) return null;

  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  const textures = ["picture", "soft", "glowSource", "table"].map((name, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    return texture;
  });
  const upload = (unit: number, image: TexImageSource) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  };

  // The colour table laid out as a strip of squares, one per level of blue
  const lut = gradeTable();
  const strip = new Uint8Array(STEPS ** 3 * 4);
  for (let b = 0; b < STEPS; b++) {
    for (let g = 0; g < STEPS; g++) {
      for (let r = 0; r < STEPS; r++) {
        const from = (r + g * STEPS + b * STEPS * STEPS) * 3;
        const to = (g * STEPS * STEPS + b * STEPS + r) * 4;
        strip.set([lut[from] + 0.5, lut[from + 1] + 0.5, lut[from + 2] + 0.5, 255], to);
      }
    }
  }
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_2D, textures[3]);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, STEPS * STEPS, STEPS, 0, gl.RGBA, gl.UNSIGNED_BYTE, strip);

  const sized = (width: number, height: number) => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return { canvas: c, ctx: c.getContext("2d", { willReadFrequently: width < WIDTH })! };
  };
  const full = sized(WIDTH, HEIGHT);
  const small = sized(WIDTH / 4, HEIGHT / 4); // for the glow and judging the room's colour
  const tiny = sized(WIDTH / 24, HEIGHT / 24); // stretched back up, a very soft blur

  const castAt = gl.getUniformLocation(program, "balance");
  const seedAt = gl.getUniformLocation(program, "seed");
  let cast: number[] | null = null;
  let frame = 0;

  return {
    reset() {
      cast = null;
      frame = 0;
    },
    draw(image: CanvasImageSource, width: number, height: number, mirrored: boolean) {
      // Crop to 3:4 from the middle, as the server does
      const cropW = Math.min(width, (height * WIDTH) / HEIGHT);
      const cropH = Math.min(height, (width * HEIGHT) / WIDTH);
      full.ctx.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? WIDTH : 0, 0);
      full.ctx.drawImage(image, (width - cropW) / 2, (height - cropH) / 2, cropW, cropH, 0, 0, WIDTH, HEIGHT);
      small.ctx.drawImage(full.canvas, 0, 0, small.canvas.width, small.canvas.height);
      tiny.ctx.drawImage(small.canvas, 0, 0, tiny.canvas.width, tiny.canvas.height);

      // The room's colour changes slowly, so check it now and then and ease towards it
      if (!cast || frame % 15 === 0) {
        const pixels = small.ctx.getImageData(0, 0, small.canvas.width, small.canvas.height).data;
        const now = colourCast(pixels, 4);
        cast = cast ? cast.map((v, i) => v + (now[i] - v) * 0.3) : now;
      }
      frame++;

      upload(0, full.canvas);
      upload(1, tiny.canvas);
      upload(2, small.canvas);
      gl.uniform3f(castAt, cast[0], cast[1], cast[2]);
      gl.uniform1f(seedAt, (frame % 97) * 1.7);
      gl.viewport(0, 0, WIDTH, HEIGHT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

export function FilmPreview({ source, mirrored, still, onUnavailable }: {
  source: RefObject<HTMLElement | null>;
  mirrored: boolean;
  /** Set for a photo, which only needs drawing once */
  still?: string;
  onUnavailable: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createRenderer>>(null);
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;

  useEffect(() => {
    const canvas = canvasRef.current!;
    try {
      renderer.current ??= createRenderer(canvas);
    } catch {
      renderer.current = null;
    }
    if (!renderer.current) return unavailable.current();
    renderer.current.reset();

    let request = 0;
    let last = 0;
    canvas.style.visibility = "hidden"; // until there is something to show
    const tick = (time: number) => {
      request = requestAnimationFrame(tick);
      if (time - last < 30) return; // about 30 frames a second is plenty
      last = time;
      const el = source.current;
      const video = el instanceof HTMLVideoElement ? el : null;
      const img = el instanceof HTMLImageElement ? el : null;
      const width = video ? (video.readyState >= 2 ? video.videoWidth : 0) : img?.complete ? img.naturalWidth : 0;
      const height = video ? video.videoHeight : (img?.naturalHeight ?? 0);
      if (!width || !height) return;
      try {
        renderer.current!.draw((video ?? img)!, width, height, mirrored);
        canvas.style.visibility = "visible";
        if (still) cancelAnimationFrame(request);
      } catch {
        cancelAnimationFrame(request);
        unavailable.current();
      }
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [source, mirrored, still]);

  return (
    <canvas
      ref={canvasRef}
      width={WIDTH}
      height={HEIGHT}
      data-testid="film-preview"
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}

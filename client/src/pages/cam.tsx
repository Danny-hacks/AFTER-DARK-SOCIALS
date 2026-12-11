// ACCESS CAM — the guest camera, opened from the QR code at the venue.
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ImageUp, Images, Loader2, RefreshCw, SwitchCamera, Zap, ZapOff, Check, HelpCircle, Sparkles } from "lucide-react";
import {
  CAM_CAPTION_MAX, CAM_MAX_BYTES, CAM_MAX_VIDEO_BYTES, CAM_MAX_VIDEO_SECONDS, CAM_RATIOS,
  type CamInfo, type CamKind, type CamRatio,
} from "@shared/cam";
import { CAM_FONT, CAM_GRADIENT, remember, getDeviceId, track } from "@/lib/cam";
import { useCamUploads, type CamUpload } from "@/hooks/use-cam-uploads";
import { usePageTitle } from "@/hooks/use-page-title";
import { LegalNote } from "@/components/legal-note";
import { PosterName } from "@/components/cam-poster-name";
import { CamTip, useCamTips } from "@/components/cam-tips";
import { FilmPreview } from "@/components/cam-film-preview";

const HOLD_MS = 350; // shorter than this is a photo, longer starts a video

// A rough likeness, only for phones that can't draw the real filter on screen
const FILM_FALLBACK = "contrast(1.07) saturate(0.9) sepia(0.07) hue-rotate(4deg)";

interface Shot {
  kind: CamKind;
  mirrored?: boolean;
  blob: Blob;
  url: string;
  ratio: CamRatio;
}

/** Every shot is 3:4 — a phone camera's own shape, and the same on the wall and gallery. */
const RATIO: CamRatio = "3x4";

/** iPhones record MP4; some Android browsers only WebM. Empty means let the browser pick. */
const recordingType = () =>
  ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"].find((t) =>
    window.MediaRecorder?.isTypeSupported(t),
  ) ?? "";

/** A video picked from the phone. */
async function readPickedVideo(file: File): Promise<Shot> {
  if (file.size > CAM_MAX_VIDEO_BYTES) throw new Error("That video is too large (100 MB max)");
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  await new Promise<void>((resolve) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => resolve(); // the server can still read formats this phone can't preview
    setTimeout(resolve, 5000);
    video.src = url;
  });
  if (Number.isFinite(video.duration) && video.duration > CAM_MAX_VIDEO_SECONDS + 1) {
    URL.revokeObjectURL(url);
    throw new Error(`Videos can be up to ${CAM_MAX_VIDEO_SECONDS} seconds — trim it and try again`);
  }
  return { kind: "video", blob: file, url, ratio: RATIO };
}

const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that photo"))), "image/jpeg", 0.95),
  );

/** A photo picked from the phone: keep the file as it is unless it needs converting. */
async function readPickedPhoto(file: File): Promise<Shot> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  if (["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= CAM_MAX_BYTES) {
    return { kind: "photo", blob: file, url, ratio: RATIO };
  }
  // HEIC or very large: re-draw as a JPEG
  const scale = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await toJpeg(canvas);
  URL.revokeObjectURL(url);
  return { kind: "photo", blob, url: URL.createObjectURL(blob), ratio: RATIO };
}

export default function CamPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const key = new URLSearchParams(useSearch()).get("k") ?? "";
  usePageTitle("ACCESS CAM");

  const { data: info, isLoading, isError, refetch } = useQuery<CamInfo>({
    queryKey: ["cam-info", slug, key],
    queryFn: async () => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}?k=${encodeURIComponent(key)}`);
      if (res.status === 404) return { name: "ACCESS", date: "", venue: "", open: false, validKey: false };
      if (!res.ok) throw new Error("offline");
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const [name, setName] = useState(() => remember.get("cam-name") ?? "");

  // So the menu's ACCESS CAM link can bring this phone back to the camera
  useEffect(() => {
    if (info?.open && info.validKey) remember.set(`cam-key-${slug}`, key);
  }, [info?.open, info?.validKey, slug, key]);

  if (isLoading) {
    return (
      <Screen>
        <Loader2 className="w-6 h-6 animate-spin text-white/70" />
      </Screen>
    );
  }

  if (isError && !info) {
    return (
      <Screen>
        <p className="text-white/85 text-sm mb-6">Can't connect. Check your signal and try again.</p>
        <button onClick={() => refetch()} className="border border-white/25 px-6 py-3 text-xs uppercase tracking-[0.2em] font-bold">
          Try again
        </button>
      </Screen>
    );
  }

  if (!info?.open || !info.validKey) {
    return (
      <Screen>
        <Title />
        <p className="text-white text-lg mb-2">ACCESS CAM is closed</p>
        <p className="text-white/75 text-sm max-w-xs mb-8">
          {info?.open
            ? "This link has expired. Scan the QR code at the venue to join."
            : "It opens on the night. Scan the QR code at the venue to join."}
        </p>
        <Link href={`/gallery/${slug}`} className="border border-white/25 px-6 py-3 text-xs uppercase tracking-[0.2em] font-bold">
          See the gallery
        </Link>
      </Screen>
    );
  }

  return (
    <Camera
      slug={slug}
      camKey={key}
      name={name}
      onNameChange={(value) => {
        setName(value);
        remember.set("cam-name", value.trim());
      }}
    />
  );
}

const iconButton = "flex flex-col items-center gap-1 text-[11px] font-medium text-white";
const iconCircle = "h-9 w-9 rounded-full bg-white/10 flex items-center justify-center";
const bigCircle = "h-12 w-12 rounded-full bg-white/10 flex items-center justify-center";

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-black text-white flex flex-col items-center justify-center text-center px-6 py-10">
      {children}
    </div>
  );
}

function Title() {
  return (
    <div className="mb-6">
      <h1 className="text-5xl leading-none" style={{ fontFamily: CAM_FONT }}>ACCESS CAM</h1>
      <div className="h-0.5 mt-2" style={{ background: CAM_GRADIENT }} />
    </div>
  );
}

function Camera({ slug, camKey, name, onNameChange }: { slug: string; camKey: string; name: string; onNameChange: (name: string) => void }) {
  const [deviceId] = useState(getDeviceId);
  const { uploads, add, retry } = useCamUploads(slug, camKey, deviceId);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [cameraState, setCameraState] = useState<"starting" | "ready" | "blocked">("starting");
  const [restart, setRestart] = useState(0);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torch, setTorch] = useState(false);
  const [flash, setFlash] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [soundOn, setSoundOn] = useState(false);
  const holdTimer = useRef<number>();
  const recorderRef = useRef<MediaRecorder | null>(null);
  const holding = useRef(false);
  const [filterOn, setFilterOn] = useState(true);
  const shotRef = useRef<HTMLElement | null>(null);
  const [exactPreview, setExactPreview] = useState(true);
  const tips = useCamTips();
  useEffect(() => track(slug, "camera"), [slug]);
  // A short message confirming what a button just did
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 1800);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    let cancelled = false;
    setCameraState("starting");
    setTorch(false);
    setTorchAvailable(false);

    (async () => {
      try {
        // Ask for the most the camera offers; it gives what it can
        const wanted = { facingMode: { ideal: facing }, width: { ideal: 4032 }, height: { ideal: 3024 } };
        // The microphone is for videos; without it the camera still works
        const stream = await navigator.mediaDevices
          .getUserMedia({ audio: true, video: wanted })
          .catch(() => navigator.mediaDevices.getUserMedia({ audio: false, video: wanted }));
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play().catch(() => {});
        const caps = stream.getVideoTracks()[0].getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchAvailable(!!caps?.torch);
        setCameraState("ready");
      } catch {
        if (!cancelled) setCameraState("blocked");
      }
    })();

    return () => {
      cancelled = true;
      stopRecording();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [facing, restart]);

  // Phones stop the camera when you switch apps; start it again on return
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") {
        stopRecording();
        return;
      }
      const track = streamRef.current?.getVideoTracks()[0];
      if (track && track.readyState === "ended") setRestart((n) => n + 1);
      else videoRef.current?.play().catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
      setNotice(torch ? "Flashlight off" : "Flashlight on");
    } catch {
      setTorchAvailable(false);
    }
  }

  async function takePhoto() {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    setError("");
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d")!;
    // Selfies are saved the way they looked on screen
    if (facing === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0);
    try {
      const blob = await toJpeg(canvas);
      setShot({ kind: "photo", blob, url: URL.createObjectURL(blob), ratio: RATIO });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function startRecording() {
    const stream = streamRef.current;
    const track = stream?.getVideoTracks()[0];
    if (!stream || !track) return;
    if (!window.MediaRecorder) {
      setError("This browser can't record video. Upload one from your phone instead.");
      return;
    }
    setError("");
    // Full HD is plenty for video and far kinder to the phone than 4K
    const size = (width: number, height: number) =>
      track.applyConstraints({ facingMode: { ideal: facing }, width: { ideal: width }, height: { ideal: height } }).catch(() => {});
    await size(1440, 1080);
    const restore = () => size(4032, 3024);
    if (!holding.current) return void restore(); // let go while getting ready

    try {
      const type = recordingType();
      const recorder = new MediaRecorder(stream, { ...(type && { mimeType: type }), videoBitsPerSecond: 6_000_000 });
      const chunks: Blob[] = [];
      const mirrored = facing === "user";
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = () => {
        recorderRef.current = null;
        setRecording(false);
        restore();
        const blob = new Blob(chunks, { type: (recorder.mimeType || type || "video/mp4").split(";")[0] });
        if (!blob.size) return setError("That didn't record — try again");
        setShot({ kind: "video", mirrored, blob, url: URL.createObjectURL(blob), ratio: RATIO });
      };
      recorder.start(1000);
      recorderRef.current = recorder;
      setSeconds(0);
      setRecording(true);
    } catch {
      restore();
      setError("This browser can't record video. Upload one from your phone instead.");
    }
  }

  function stopRecording() {
    holding.current = false;
    window.clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function pressShutter(e: React.PointerEvent<HTMLButtonElement>) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    holding.current = true;
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = undefined;
      startRecording();
    }, HOLD_MS);
  }

  function releaseShutter() {
    const tapped = holdTimer.current !== undefined;
    stopRecording();
    if (tapped) takePhoto();
  }

  // Count the seconds and stop at the limit
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const t = setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      setSeconds(Math.min(CAM_MAX_VIDEO_SECONDS, elapsed));
      if (elapsed >= CAM_MAX_VIDEO_SECONDS) stopRecording();
    }, 100);
    return () => clearInterval(t);
  }, [recording]);

  async function pickMedia(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    const isVideo = file.type.startsWith("video/");
    try {
      setShot(isVideo ? await readPickedVideo(file) : await readPickedPhoto(file));
    } catch (err) {
      setError(isVideo ? (err as Error).message : "Couldn't open that photo. Try another one.");
    }
  }

  function closePreview() {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    setCaption("");
    setSoundOn(false);
    videoRef.current?.play().catch(() => {});
  }

  function postShot() {
    if (!shot) return;
    add({ kind: shot.kind, filter: filterOn, mirrored: shot.mirrored, blob: shot.blob, ratio: shot.ratio, caption: caption.trim(), displayName: name.trim() });
    closePreview();
  }

  const { width, height } = CAM_RATIOS[RATIO];
  const showTips = cameraState === "ready" && !shot && !recording;
  const look = filterOn && !exactPreview ? FILM_FALLBACK : "none";

  function toggleFilter() {
    setFilterOn(!filterOn);
    setNotice(filterOn ? "Filter off · original colours" : "Film filter on");
    if (tips.current === "filter") tips.next();
  }

  function flipCamera() {
    setFacing(facing === "user" ? "environment" : "user");
    setNotice(facing === "user" ? "Back camera" : "Front camera");
  }

  return (
    <div className="fixed inset-0 bg-black text-white flex flex-col select-none">
      <header className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <span className="text-2xl leading-none" style={{ fontFamily: CAM_FONT }}>ACCESS CAM</span>
        <div className="flex items-start gap-3">
          {!shot && torchAvailable && (
            <button onClick={toggleTorch} aria-pressed={torch} aria-label="Flashlight" className={iconButton}>
              <span className={iconCircle}>
                {torch ? <Zap className="w-4 h-4 text-[#f4cf2f]" /> : <ZapOff className="w-4 h-4" />}
              </span>
              Flash
            </button>
          )}
          <div className="relative">
            <Link href={`/gallery/${slug}`} aria-label="Gallery" className={iconButton}>
              <span className={iconCircle}><Images className="w-4 h-4" /></span>
              Gallery
            </Link>
            {showTips && <CamTip id="gallery" place="below-right" tips={tips} />}
          </div>
          {!shot && (
            <button onClick={tips.replay} aria-label="How to use the camera" className={iconButton}>
              <span className={iconCircle}><HelpCircle className="w-4 h-4" /></span>
              Help
            </button>
          )}
        </div>
      </header>

      {/* Viewfinder: the largest box of the frame's shape that fits */}
      <div className="flex-1 min-h-0 flex items-center justify-center px-2" style={{ containerType: "size" }}>
        <div
          className="relative overflow-hidden bg-neutral-900"
          style={{ width: `min(100cqw, calc(100cqh * ${width / height}))`, aspectRatio: `${width} / ${height}` }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="absolute inset-0 w-full h-full object-cover"
            style={{ filter: look, transform: facing === "user" ? "scaleX(-1)" : undefined }}
          />
          {shot?.kind === "photo" && <img ref={(el) => (shotRef.current = el)} src={shot.url} alt="Your photo" className="absolute inset-0 w-full h-full object-cover" style={{ filter: look }} />}
          {shot?.kind === "video" && (
            <video
              ref={(el) => (shotRef.current = el)}
              src={shot.url}
              autoPlay
              loop
              playsInline
              muted={!soundOn}
              onClick={() => setSoundOn(!soundOn)}
              className="absolute inset-0 w-full h-full object-cover bg-black"
              style={{ filter: look, transform: shot.mirrored ? "scaleX(-1)" : undefined }}
            />
          )}
          {!shot && cameraState !== "ready" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-10 bg-neutral-900">
              {cameraState === "starting" ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin text-white/70 mb-3" />
                  <p className="text-white/75 text-sm">Allow camera access to start</p>
                </>
              ) : (
                <>
                  <p className="text-sm mb-1">Camera not available</p>
                  <p className="text-white/75 text-xs mb-5">
                    Allow camera access in your browser, or post a photo or video from your phone.
                  </p>
                  <label className="rounded-full bg-white text-black px-5 py-3 text-xs font-bold uppercase tracking-[0.15em] cursor-pointer">
                    Upload from your phone
                    <input type="file" accept="image/*,video/*" className="sr-only" onChange={pickMedia} />
                  </label>
                  <button onClick={() => setRestart((n) => n + 1)} className="mt-4 text-white/75 text-xs underline">
                    Try the camera again
                  </button>
                </>
              )}
            </div>
          )}
          {filterOn && exactPreview && (shot || cameraState === "ready") && (
            <FilmPreview
              source={shot ? shotRef : videoRef}
              mirrored={shot ? !!shot.mirrored : facing === "user"}
              still={shot?.kind === "photo" ? shot.url : undefined}
              onUnavailable={() => setExactPreview(false)}
            />
          )}
          {filterOn && !exactPreview && (shot || cameraState === "ready") && (
            <>
              {/* Green-tinted shadows and darker corners, like the film */}
              <div className="absolute inset-0 pointer-events-none mix-blend-screen" style={{ background: "rgb(8,16,17)" }} />
              <div className="absolute inset-0 pointer-events-none" style={{ background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.35) 100%)" }} />
            </>
          )}
          <img src={`/api/cam/${slug}/frame/${RATIO}`} alt="" className="absolute inset-0 w-full h-full pointer-events-none" />
          {!recording && (shot || cameraState === "ready") && (
            <div className="absolute top-3 right-3 z-20">
              <button
                type="button"
                onClick={toggleFilter}
                aria-pressed={filterOn}
                className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold shadow-lg ${filterOn ? "bg-[#e6bf5c] text-black" : "bg-black/70 text-white border border-white/40"}`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                {filterOn ? "Filter on" : "Filter off"}
              </button>
              {showTips && <CamTip id="filter" place="below-right" tips={tips} />}
            </div>
          )}
          {notice && (
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 whitespace-nowrap rounded-full bg-black/75 px-4 py-2 text-sm font-bold pointer-events-none" role="status">
              {notice}
            </span>
          )}
          {flash && <div className="absolute inset-0 bg-white" />}
          {recording && (
            <span className="absolute top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#e0241b] px-3 py-1 text-xs font-bold tabular-nums" role="status">
              ● 0:{String(Math.floor(seconds)).padStart(2, "0")} / 0:{CAM_MAX_VIDEO_SECONDS}
            </span>
          )}
          {shot?.kind === "video" && !soundOn && (
            <span className="absolute top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/60 px-3 py-1 text-xs pointer-events-none">
              Tap for sound
            </span>
          )}
        </div>
      </div>

      <UploadStatus uploads={uploads} onRetry={retry} />
      {error && <p role="alert" className="text-center text-[#ff7b7b] text-xs px-4 pb-1">{error}</p>}

      <div className="px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {shot ? (
          <form onSubmit={(e) => { e.preventDefault(); postShot(); }} className="max-w-md mx-auto">
            <input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={CAM_CAPTION_MAX}
              placeholder="Add a caption (optional)"
              aria-label="Caption"
              className="w-full bg-white/10 rounded-xl px-4 py-3 text-base placeholder:text-white/50 focus:outline-none focus:ring-1 focus:ring-[#e6bf5c]"
            />
            <div className="mt-3">
              <PosterName value={name} onChange={onNameChange} />
            </div>
            <p className="text-white text-xs leading-relaxed mb-1">
              Your photos and videos may appear on the live wall and After Dark Socials' pages.
            </p>
            <LegalNote action="posting" className="mb-3" />
            <div className="flex gap-3">
              <button type="button" onClick={closePreview} className="flex-1 rounded-xl bg-white/10 py-4 text-sm font-bold uppercase tracking-[0.2em]">
                Retake
              </button>
              <button type="submit" className="flex-1 rounded-xl py-4 text-sm font-bold uppercase tracking-[0.2em] text-black" style={{ background: CAM_GRADIENT }}>
                Post
              </button>
            </div>
          </form>
        ) : (
          <div className="max-w-xs mx-auto">
            <p className="text-center text-white/75 text-xs mb-2">
              {recording ? "Let go to stop" : "Tap for photo · hold for video"}
            </p>
            <div className="flex items-center justify-between">
              <div className={`relative ${recording ? "invisible" : ""}`}>
                <label className={`${iconButton} cursor-pointer`} aria-label="Upload from your phone">
                  <span className={bigCircle}><ImageUp className="w-5 h-5" /></span>
                  Upload
                  <input type="file" accept="image/*,video/*" className="sr-only" onChange={pickMedia} />
                </label>
                {showTips && <CamTip id="upload" place="above-left" tips={tips} />}
              </div>
              <div className="relative">
                <button
                  onPointerDown={pressShutter}
                  onPointerUp={releaseShutter}
                  onPointerCancel={stopRecording}
                  onClick={(e) => { if (e.detail === 0) takePhoto(); }} // keyboard
                  onContextMenu={(e) => e.preventDefault()}
                  disabled={cameraState !== "ready"}
                  aria-label="Take photo, or hold to record video"
                  className={`block w-[76px] h-[76px] rounded-full border-4 p-1 disabled:opacity-30 transition-transform touch-none ${recording ? "border-[#e0241b] scale-110" : "border-white"}`}
                  style={{ WebkitTouchCallout: "none" }}
                >
                  <span className={`block w-full h-full transition-all ${recording ? "rounded-xl scale-75 bg-[#e0241b]" : "rounded-full bg-white"}`} />
                </button>
                {showTips && <CamTip id="shutter" place="above-center" tips={tips} />}
              </div>
              <div className={`relative ${recording ? "invisible" : ""}`}>
                <button onClick={flipCamera} aria-label="Switch camera" className={iconButton}>
                  <span className={bigCircle}><SwitchCamera className="w-5 h-5" /></span>
                  Flip
                </button>
                {showTips && <CamTip id="flip" place="above-right" tips={tips} />}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function UploadStatus({ uploads, onRetry }: { uploads: CamUpload[]; onRetry: () => void }) {
  const active = uploads.filter((u) => u.state === "queued" || u.state === "uploading");
  const failed = [...uploads].reverse().find((u) => u.state === "failed");
  const last = uploads[uploads.length - 1];

  // The success message goes away on its own
  const [dismissed, setDismissed] = useState("");
  useEffect(() => {
    if (last?.state !== "done") return;
    const t = setTimeout(() => setDismissed(last.id), 4000);
    return () => clearTimeout(t);
  }, [last?.id, last?.state]);

  if (active.length) {
    const current = active.find((u) => u.state === "uploading") ?? active[0];
    return (
      <div className="px-5 pt-2 max-w-md w-full mx-auto" role="status">
        <p className="text-white/80 text-xs mb-1">
          {current.kind === "video" && current.progress >= 90
            ? "Adding the frame to your video — keep this page open"
            : `Uploading ${current.progress}%`}
          {active.length > 1 ? ` · ${active.length - 1} more waiting` : ""}
        </p>
        <div className="h-1 rounded bg-white/10 overflow-hidden">
          <div className="h-full transition-all" style={{ width: `${current.progress}%`, background: CAM_GRADIENT }} />
        </div>
      </div>
    );
  }
  if (failed) {
    return (
      <div className="px-5 pt-2 flex items-center justify-center gap-3 text-xs" role="alert">
        <span className="text-[#ff7b7b]">{failed.error}</span>
        {failed.canRetry && (
          <button onClick={onRetry} className="flex items-center gap-1 underline">
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        )}
      </div>
    );
  }
  if (last?.state === "done" && dismissed !== last.id) {
    return (
      <p className="px-5 pt-2 flex items-center justify-center gap-1.5 text-xs text-[#7ee29a]" role="status">
        <Check className="w-3.5 h-3.5" />
        {last.waitingApproval ? "Sent — it'll appear once approved" : "Posted — look for it on the big screen"}
      </p>
    );
  }
  return null;
}

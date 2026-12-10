// ACCESS CAM — the guest camera, opened from the QR code at the venue.
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ImageUp, Images, Loader2, RefreshCw, SwitchCamera, Zap, ZapOff, Check } from "lucide-react";
import { CAM_CAPTION_MAX, CAM_MAX_BYTES, CAM_RATIOS, type CamInfo, type CamRatio } from "@shared/cam";
import { CAM_FONT, CAM_GRADIENT, randomId, remember } from "@/lib/cam";
import { useCamUploads, type CamUpload } from "@/hooks/use-cam-uploads";
import { usePageTitle } from "@/hooks/use-page-title";

interface Shot {
  blob: Blob;
  url: string;
  ratio: CamRatio;
}

function getDeviceId(): string {
  const saved = remember.get("cam-device-id");
  if (saved) return saved;
  const id = randomId();
  remember.set("cam-device-id", id);
  return id;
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
  const ratio: CamRatio = img.naturalHeight / img.naturalWidth > 1.55 ? "9x16" : "3x4";
  if (["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= CAM_MAX_BYTES) {
    return { blob: file, url, ratio };
  }
  // HEIC or very large: re-draw as a JPEG
  const scale = Math.min(1, 4096 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await toJpeg(canvas);
  URL.revokeObjectURL(url);
  return { blob, url: URL.createObjectURL(blob), ratio };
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
  const [joined, setJoined] = useState(() => remember.get("cam-joined") === "1");

  if (isLoading) {
    return (
      <Screen>
        <Loader2 className="w-6 h-6 animate-spin text-white/40" />
      </Screen>
    );
  }

  if (isError && !info) {
    return (
      <Screen>
        <p className="text-white/70 text-sm mb-6">Can't connect. Check your signal and try again.</p>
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
        <p className="text-white/50 text-sm max-w-xs mb-8">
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

  if (!joined) {
    return (
      <Screen>
        <Title />
        <p className="text-white/50 text-sm mb-8">
          Your shots, live on the big screen{info.venue ? ` at ${info.venue}` : ""}.
        </p>
        <form
          className="w-full max-w-xs"
          onSubmit={(e) => {
            e.preventDefault();
            remember.set("cam-name", name.trim());
            remember.set("cam-joined", "1");
            setJoined(true);
          }}
        >
          <label htmlFor="cam-name" className="block text-left text-[11px] uppercase tracking-[0.2em] text-[#e6bf5c] mb-2">
            Your name or Instagram (optional)
          </label>
          <input
            id="cam-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            placeholder="@yourhandle"
            autoComplete="nickname"
            className="w-full bg-white/5 border border-white/15 rounded-xl px-4 py-3 text-base text-white placeholder:text-white/25 focus:outline-none focus:border-[#e6bf5c]"
          />
          <button
            type="submit"
            className="w-full mt-4 rounded-xl py-4 text-sm uppercase tracking-[0.2em] font-bold text-black"
            style={{ background: CAM_GRADIENT }}
          >
            Open camera
          </button>
          <p className="text-white/40 text-xs mt-4 leading-relaxed">
            Your photos may appear on the live wall and After Dark Socials' pages.
          </p>
        </form>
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
  const [editingName, setEditingName] = useState(false);
  const [deviceId] = useState(getDeviceId);
  const { uploads, add, retry } = useCamUploads(slug, camKey, deviceId);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [ratio, setRatio] = useState<CamRatio>("9x16");
  const [cameraState, setCameraState] = useState<"starting" | "ready" | "blocked">("starting");
  const [restart, setRestart] = useState(0);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torch, setTorch] = useState(false);
  const [flash, setFlash] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setCameraState("starting");
    setTorch(false);
    setTorchAvailable(false);

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // Ask for the most the camera offers; it gives what it can
          video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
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
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [facing, restart]);

  // Phones stop the camera when you switch apps; start it again on return
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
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
      setShot({ blob, url: URL.createObjectURL(blob), ratio });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    try {
      setShot(await readPickedPhoto(file));
    } catch {
      setError("Couldn't open that photo. Try another one.");
    }
  }

  function closePreview() {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    setCaption("");
    videoRef.current?.play().catch(() => {});
  }

  function postShot() {
    if (!shot) return;
    add({ blob: shot.blob, ratio: shot.ratio, caption: caption.trim(), displayName: name.trim() });
    setEditingName(false);
    closePreview();
  }

  const shownRatio = shot?.ratio ?? ratio;
  const { width, height } = CAM_RATIOS[shownRatio];

  return (
    <div className="fixed inset-0 bg-black text-white flex flex-col select-none">
      <header className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <span className="text-2xl leading-none" style={{ fontFamily: CAM_FONT }}>ACCESS CAM</span>
        <div className="flex items-center gap-2">
          {!shot && (
            <button
              onClick={() => setRatio(ratio === "9x16" ? "3x4" : "9x16")}
              className="h-9 px-3 rounded-full bg-white/10 text-xs font-bold"
              aria-label={`Shape ${CAM_RATIOS[ratio].label}, tap to change`}
            >
              {CAM_RATIOS[ratio].label}
            </button>
          )}
          {!shot && torchAvailable && (
            <button onClick={toggleTorch} aria-pressed={torch} aria-label="Flashlight" className="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center">
              {torch ? <Zap className="w-4 h-4 text-[#f4cf2f]" /> : <ZapOff className="w-4 h-4" />}
            </button>
          )}
          <Link href={`/gallery/${slug}`} aria-label="Gallery" className="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center">
            <Images className="w-4 h-4" />
          </Link>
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
            style={facing === "user" ? { transform: "scaleX(-1)" } : undefined}
          />
          {shot && <img src={shot.url} alt="Your photo" className="absolute inset-0 w-full h-full object-cover" />}
          {!shot && cameraState !== "ready" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-10 bg-neutral-900">
              {cameraState === "starting" ? (
                <>
                  <Loader2 className="w-6 h-6 animate-spin text-white/40 mb-3" />
                  <p className="text-white/50 text-sm">Allow camera access to start</p>
                </>
              ) : (
                <>
                  <p className="text-sm mb-1">Camera not available</p>
                  <p className="text-white/50 text-xs mb-5">You can still post a photo from your phone.</p>
                  <label className="rounded-full bg-white text-black px-5 py-3 text-xs font-bold uppercase tracking-[0.15em] cursor-pointer">
                    Upload from your phone
                    <input type="file" accept="image/*" className="sr-only" onChange={pickPhoto} />
                  </label>
                  <button onClick={() => setRestart((n) => n + 1)} className="mt-4 text-white/50 text-xs underline">
                    Try the camera again
                  </button>
                </>
              )}
            </div>
          )}
          <img src={`/api/cam/${slug}/frame/${shownRatio}`} alt="" className="absolute inset-0 w-full h-full pointer-events-none" />
          {flash && <div className="absolute inset-0 bg-white" />}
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
              className="w-full bg-white/10 rounded-xl px-4 py-3 text-base placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-[#e6bf5c]"
            />
            {editingName ? (
              <input
                value={name}
                onChange={(e) => onNameChange(e.target.value)}
                maxLength={30}
                autoFocus
                placeholder="Your name or @handle"
                aria-label="Your name"
                className="w-full bg-white/10 rounded-xl px-4 py-3 mt-2 mb-3 text-base placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-[#e6bf5c]"
              />
            ) : (
              <p className="text-white/40 text-xs mt-2 mb-3">
                Posting as {name.trim() || "a guest"} ·{" "}
                <button type="button" onClick={() => setEditingName(true)} className="underline">change name</button>
              </p>
            )}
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
          <div className="flex items-center justify-between max-w-xs mx-auto">
            <label className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center cursor-pointer" aria-label="Upload from your phone">
              <ImageUp className="w-5 h-5" />
              <input type="file" accept="image/*" className="sr-only" onChange={pickPhoto} />
            </label>
            <button
              onClick={takePhoto}
              disabled={cameraState !== "ready"}
              aria-label="Take photo"
              className="w-[76px] h-[76px] rounded-full border-4 border-white p-1 disabled:opacity-30 active:scale-95 transition-transform"
            >
              <span className="block w-full h-full rounded-full bg-white" />
            </button>
            <button
              onClick={() => setFacing(facing === "user" ? "environment" : "user")}
              aria-label="Switch camera"
              className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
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
        <p className="text-white/60 text-xs mb-1">
          Uploading {current.progress}%{active.length > 1 ? ` · ${active.length - 1} more waiting` : ""}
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

// Helpers shared by the ACCESS CAM pages.
import type { CamStatKind } from "@shared/cam";

export const CAM_FONT = "'Bebas Neue', Impact, sans-serif";
/** The poster colours that run around the frame. */
export const CAM_GRADIENT = "linear-gradient(90deg,#d62828,#22b24c,#f4cf2f,#2f9be0)";

export function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older browsers, and plain-http testing on a LAN address
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16),
  );
}

// Private browsing can make localStorage throw — the camera must still work.
export const remember = {
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch {}
  },
};

/** A random id kept on this phone; it's how we know which shots are yours. */
export function getDeviceId(): string {
  const saved = remember.get("cam-device-id");
  if (saved) return saved;
  const id = randomId();
  remember.set("cam-device-id", id);
  return id;
}

/** Counts a visit, view, save or share for the admin stats. Failures don't matter. */
export function track(slug: string, kind: CamStatKind, mediaId?: string) {
  fetch(`/api/cam/${encodeURIComponent(slug)}/track`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, mediaId, deviceId: getDeviceId() }),
    keepalive: true,
  }).catch(() => {});
}

export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/**
 * Save a photo or video on a phone or computer. Phones get the share sheet
 * (which has "Save Image" / "Save Video"); everything else gets a download.
 */
export async function saveMedia(url: string, fileName: string): Promise<boolean> {
  const download = `${url}?download=1&device=${encodeURIComponent(getDeviceId())}`;
  const isTouch = window.matchMedia?.("(pointer: coarse)").matches;
  if (isTouch && navigator.canShare) {
    try {
      const res = await fetch(download);
      if (!res.ok) throw new Error("download refused");
      const blob = await res.blob();
      const file = new File([blob], fileName, { type: fileName.endsWith(".mp4") ? "video/mp4" : "image/jpeg" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        return true;
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") return false; // they closed the sheet
    }
  }
  const a = document.createElement("a");
  a.href = download;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}

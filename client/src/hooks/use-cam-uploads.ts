import { useCallback, useSyncExternalStore } from "react";
import type { CamKind, CamRatio } from "@shared/cam";
import { randomId } from "@/lib/cam";

export interface CamShot {
  blob: Blob;
  kind: CamKind;
  /** A selfie video, to be flipped so it matches what was on screen */
  mirrored?: boolean;
  /** Apply the film look to the shared copy */
  filter: boolean;
  ratio: CamRatio;
  caption: string;
  displayName: string;
}

export interface CamUpload extends CamShot {
  id: string;
  state: "queued" | "uploading" | "done" | "failed";
  progress: number; // 0–100
  waitingApproval?: boolean;
  error?: string;
  canRetry?: boolean;
}

class Refused extends Error {}

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  // 4xx means trying again won't help; anything else might be a blip
  if (res.status >= 400 && res.status < 500) throw new Refused(data.error || "Couldn't post that");
  throw new Error(data.error || "Server error");
}

function put(url: string, blob: Blob, onProgress: (fraction: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", blob.type || "image/jpeg");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.timeout = blob.type.startsWith("video/") ? 600_000 : 120_000;
    xhr.ontimeout = () => reject(new Error("Timed out"));
    xhr.send(blob);
  });
}

// The queue lives outside the camera screen, so uploads carry on while the
// guest looks at the gallery and comes back.
type Job = CamUpload & { slug: string; key: string; deviceId: string };

let queue: Job[] = [];
let busy = false;
const listeners = new Set<() => void>();

function setQueue(next: Job[]) {
  queue = next;
  listeners.forEach((l) => l());
  void work();
}

const update = (id: string, patch: Partial<CamUpload>) =>
  setQueue(queue.map((u) => (u.id === id ? { ...u, ...patch } : u)));

const retry = () =>
  setQueue(queue.map((u) => (u.state === "failed" && u.canRetry ? { ...u, state: "queued", progress: 0 } : u)));

/** Uploads shots one at a time in the background so guests can keep shooting. */
async function work() {
  const next = queue.find((u) => u.state === "queued");
  if (!next || busy) return;
  busy = true;
  update(next.id, { state: "uploading" });

  const base = `/api/cam/${encodeURIComponent(next.slug)}`;
  const ids = { k: next.key, deviceId: next.deviceId, uploadId: next.id };
  for (let attempt = 1; ; attempt++) {
    try {
      let result = await post(`${base}/upload-url`, ids);
      if (!result.done) {
        await put(result.uploadURL, next.blob, (f) => update(next.id, { progress: Math.round(f * 90) }));
        result = await post(`${base}/complete`, {
          ...ids,
          kind: next.kind,
          mirrored: next.mirrored,
          filter: next.filter,
          ratio: next.ratio,
          caption: next.caption,
          displayName: next.displayName,
        });
      }
      busy = false;
      update(next.id, { state: "done", progress: 100, waitingApproval: result.status !== "approved" });
      return;
    } catch (e) {
      const refused = e instanceof Refused;
      if (refused || attempt >= 4) {
        busy = false;
        update(next.id, {
          state: "failed",
          canRetry: !refused,
          error: refused ? (e as Error).message : `No connection — your ${next.kind} is saved here`,
        });
        return;
      }
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

// Try again as soon as the phone gets signal back
window.addEventListener("online", retry);
// Warn before closing the page with something still to send
window.addEventListener("beforeunload", (e) => {
  if (queue.some((u) => u.state !== "done" && !(u.state === "failed" && !u.canRetry))) {
    e.preventDefault();
    e.returnValue = "";
  }
});

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useCamUploads(slug: string, key: string, deviceId: string) {
  const all = useSyncExternalStore(subscribe, () => queue);
  const uploads = all.filter((u) => u.slug === slug);

  const add = useCallback(
    (shot: CamShot) => {
      setQueue([...queue, { ...shot, slug, key, deviceId, id: randomId(), state: "queued", progress: 0 }]);
    },
    [slug, key, deviceId],
  );

  return { uploads, add, retry };
}

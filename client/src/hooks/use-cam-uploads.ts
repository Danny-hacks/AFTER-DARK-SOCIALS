import { useCallback, useEffect, useRef, useState } from "react";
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

/** Uploads shots one at a time in the background so guests can keep shooting. */
export function useCamUploads(slug: string, key: string, deviceId: string) {
  const [uploads, setUploads] = useState<CamUpload[]>([]);
  const busy = useRef(false);

  const update = useCallback((id: string, patch: Partial<CamUpload>) => {
    setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...patch } : u)));
  }, []);

  const add = useCallback((shot: CamShot) => {
    setUploads((list) => [...list, { ...shot, id: randomId(), state: "queued", progress: 0 }]);
  }, []);

  const retry = useCallback(() => {
    setUploads((list) =>
      list.map((u) => (u.state === "failed" && u.canRetry ? { ...u, state: "queued", progress: 0 } : u)),
    );
  }, []);

  useEffect(() => {
    const next = uploads.find((u) => u.state === "queued");
    if (!next || busy.current) return;
    busy.current = true;
    update(next.id, { state: "uploading" });

    (async () => {
      const base = `/api/cam/${encodeURIComponent(slug)}`;
      const ids = { k: key, deviceId, uploadId: next.id };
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
          busy.current = false;
          update(next.id, { state: "done", progress: 100, waitingApproval: result.status !== "approved" });
          return;
        } catch (e) {
          const refused = e instanceof Refused;
          if (refused || attempt >= 4) {
            busy.current = false;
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
    })();
  }, [uploads, slug, key, deviceId, update]);

  // Try again as soon as the phone gets signal back
  useEffect(() => {
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry]);

  const unfinished = uploads.some((u) => u.state !== "done" && !(u.state === "failed" && !u.canRetry));
  useEffect(() => {
    if (!unfinished) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unfinished]);

  return { uploads, add, retry };
}

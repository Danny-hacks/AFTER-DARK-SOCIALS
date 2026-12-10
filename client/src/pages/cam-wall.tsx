// ACCESS CAM live wall — runs fullscreen on the venue TV.
// Open it with the same ?k= as the camera link to show the "scan to join" QR.
import { useEffect, useRef, useState } from "react";
import { useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { camImage, type CamInfo, type CamItem } from "@shared/cam";
import { CAM_FONT, CAM_GRADIENT, timeAgo } from "@/lib/cam";
import { usePageTitle } from "@/hooks/use-page-title";

const ROTATE_MS = 6000;
const POLL_MS = 3000;

export default function CamWallPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const key = new URLSearchParams(useSearch()).get("k") ?? "";
  usePageTitle("ACCESS CAM Wall");

  // A failed poll keeps the last good data, so the TV never shows an error
  const { data } = useQuery<{ items: CamItem[]; total: number }>({
    queryKey: ["cam-wall", slug],
    queryFn: async () => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}/media?limit=60`);
      if (!res.ok) throw new Error("offline");
      return res.json();
    },
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
  });
  const { data: info } = useQuery<CamInfo>({
    queryKey: ["cam-info", slug, key],
    queryFn: async () => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}?k=${encodeURIComponent(key)}`);
      if (!res.ok) throw new Error("offline");
      return res.json();
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
  });
  const items = data?.items ?? [];

  const [qr, setQr] = useState("");
  const showQr = !!info?.validKey;
  useEffect(() => {
    if (!showQr) return setQr("");
    const link = `${window.location.origin}/cam/${slug}?k=${encodeURIComponent(key)}`;
    QRCode.toDataURL(link, { width: 600, margin: 1 }).then(setQr).catch(() => {});
  }, [showQr, slug, key]);

  const heroes = useHeroRotation(items);
  useWakeLock();

  return (
    <div
      className="fixed inset-0 overflow-hidden cursor-none text-white flex flex-col"
      style={{
        padding: "3vh 3vw",
        background: "radial-gradient(ellipse at 10% 100%,#3a0808 0%,transparent 55%),radial-gradient(ellipse at 95% 0%,#061a30 0%,transparent 50%),#050505",
      }}
    >
      <header className="flex items-end justify-between" style={{ marginBottom: "3vh" }}>
        <div>
          <div className="flex items-baseline" style={{ gap: "1.2vw" }}>
            <h1 className="leading-none" style={{ fontFamily: CAM_FONT, fontSize: "7vh" }}>ACCESS CAM</h1>
            <span className="uppercase text-[#e6bf5c] font-bold tracking-[0.35em]" style={{ fontSize: "1.8vh" }}>
              {[info?.venue, info?.date].filter(Boolean).join(" · ")}
            </span>
          </div>
          <div style={{ height: "0.4vh", width: "20vw", background: CAM_GRADIENT, marginTop: "0.8vh" }} />
        </div>
        <div className="flex items-baseline" style={{ gap: "2vw" }}>
          {!!data?.total && (
            <span className="text-white/60" style={{ fontSize: "1.8vh" }}>
              <b className="text-white" style={{ fontFamily: CAM_FONT, fontSize: "4.5vh", marginRight: "0.4vw" }}>{data.total}</b>
              shots tonight
            </span>
          )}
          {info?.open && (
            <span className="text-[#ff3b30] font-bold tracking-[0.3em]" style={{ fontSize: "1.8vh" }}>● LIVE</span>
          )}
        </div>
      </header>

      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center">
          {qr && <img src={qr} alt="QR code to join" className="rounded-2xl" style={{ height: "42vh" }} />}
          <p style={{ fontFamily: CAM_FONT, fontSize: "9vh", marginTop: "3vh", lineHeight: 1 }}>
            {qr ? "SCAN TO JOIN THE ACCESS CAM" : "THE ACCESS CAM"}
          </p>
          <p className="text-[#e6bf5c] uppercase tracking-[0.35em]" style={{ fontSize: "2.2vh", marginTop: "1.5vh" }}>
            Your shots · live on this screen
          </p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex" style={{ gap: "3vw" }}>
          {/* Two large shots */}
          <div className="flex min-h-0" style={{ gap: "1.5vw", flex: "0 0 57%" }}>
            {heroes.map((item, slot) => (
              <div key={slot} className="flex-1 min-w-0 flex flex-col min-h-0">
                {item && (
                  <AnimatePresence mode="wait">
                    <motion.figure
                      key={item.id}
                      className="flex-1 min-h-0 flex flex-col"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.5 }}
                    >
                      {item.type === "video" ? (
                        <video
                          src={camImage(item.id, "display")}
                          poster={camImage(item.id, "thumb")}
                          muted
                          autoPlay
                          loop
                          playsInline
                          className="flex-1 min-h-0 w-full object-contain object-top"
                        />
                      ) : (
                        <img src={camImage(item.id, "display")} alt="" className="flex-1 min-h-0 w-full object-contain object-top" />
                      )}
                      <figcaption className="text-center" style={{ height: "8vh", paddingTop: "1.2vh" }}>
                        <p className="font-bold truncate" style={{ fontSize: "2.4vh" }}>
                          {[item.displayName, item.caption && `“${item.caption}”`].filter(Boolean).join(" · ")}
                        </p>
                        <p className="text-white/40" style={{ fontSize: "1.6vh" }}>{timeAgo(item.createdAt)}</p>
                      </figcaption>
                    </motion.figure>
                  </AnimatePresence>
                )}
              </div>
            ))}
          </div>

          {/* Latest eight + QR */}
          <div className="flex-1 min-w-0 flex flex-col justify-between min-h-0">
            <div className="grid grid-cols-4" style={{ gap: "0.8vw" }}>
              {items.slice(0, 8).map((item) => (
                <motion.img
                  layout
                  key={item.id}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  src={camImage(item.id, "thumb")}
                  alt=""
                  className="w-full object-contain"
                  style={{ height: "22vh" }}
                />
              ))}
            </div>
            {qr && (
              <div className="flex items-center rounded-2xl border border-white/15 bg-white/5" style={{ padding: "1.5vh 1.2vw", gap: "1.2vw" }}>
                <img src={qr} alt="QR code to join" className="rounded-lg shrink-0" style={{ height: "20vh", width: "20vh" }} />
                <div>
                  <p className="leading-none" style={{ fontFamily: CAM_FONT, fontSize: "5vh" }}>SCAN TO JOIN THE ACCESS CAM</p>
                  <p className="text-[#e6bf5c] uppercase tracking-[0.25em]" style={{ fontSize: "1.4vh", marginTop: "1vh" }}>
                    Your shots · live on this screen
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Which two shots are on the big spots. A brand-new post jumps straight on;
 * otherwise one spot changes every few seconds, cycling through everything.
 */
function useHeroRotation(items: CamItem[]): (CamItem | undefined)[] {
  const [slots, setSlots] = useState<(string | undefined)[]>([undefined, undefined]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const seen = useRef<Set<string> | null>(null);
  const fresh = useRef<string[]>([]);
  const cursor = useRef(0);
  const nextSlot = useRef(0);
  const lastChange = useRef(0);

  const advance = useRef(() => {
    const list = itemsRef.current;
    if (!list.length) return;
    setSlots((current) => {
      // Drop anything that has since been hidden or deleted
      const next = current.map((id) => (list.some((i) => i.id === id) ? id : undefined));
      const pick = (): string | undefined => {
        while (fresh.current.length) {
          const id = fresh.current.shift()!;
          if (list.some((i) => i.id === id) && !next.includes(id)) return id;
        }
        for (let n = 0; n < list.length; n++) {
          const id = list[cursor.current++ % list.length].id;
          if (!next.includes(id)) return id;
        }
        return undefined;
      };
      const empty = next.indexOf(undefined);
      if (empty !== -1) {
        next.forEach((id, i) => { if (!id) next[i] = pick(); });
      } else {
        const id = pick();
        if (id) {
          next[nextSlot.current] = id;
          nextSlot.current = 1 - nextSlot.current;
        }
      }
      return next;
    });
    lastChange.current = Date.now();
  }).current;

  const ids = items.map((i) => i.id).join();
  useEffect(() => {
    if (!items.length) {
      setSlots([undefined, undefined]);
      return;
    }
    const isFirstLoad = !seen.current;
    const newOnes = isFirstLoad ? [] : items.filter((i) => !seen.current!.has(i.id)).map((i) => i.id);
    seen.current = new Set([...Array.from(seen.current ?? []), ...items.map((i) => i.id)]);
    fresh.current.push(...newOnes.reverse());
    const gone = slots.some((id) => id && !items.some((i) => i.id === id));
    if (isFirstLoad || gone || newOnes.length) advance();
  }, [ids]);

  useEffect(() => {
    const t = setInterval(() => {
      if (Date.now() - lastChange.current >= ROTATE_MS) advance();
    }, 500);
    return () => clearInterval(t);
  }, [advance]);

  // A hidden post leaves the screen the moment the list says so
  return slots.map((id) => items.find((i) => i.id === id));
}

/** Stop the TV's browser from going to sleep. */
function useWakeLock() {
  useEffect(() => {
    let lock: { release(): Promise<void> } | undefined;
    const request = () => {
      (navigator as any).wakeLock?.request("screen").then((l: typeof lock) => (lock = l)).catch(() => {});
    };
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, []);
}

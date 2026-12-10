// ACCESS CAM live wall — runs fullscreen on the venue TV.
// Open it with the same ?k= as the camera link to show the "scan to join" QR.
//
// Three big shots at a time, picked at random, one swapping every few seconds.
// A brand-new post takes over the whole screen for a moment first.
import { useEffect, useRef, useState } from "react";
import { useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { camImage, type CamInfo, type CamItem } from "@shared/cam";
import { CAM_FONT, CAM_GRADIENT } from "@/lib/cam";
import { usePageTitle } from "@/hooks/use-page-title";

const SWAP_MS = 4500; // one of the three changes this often
const SPOTLIGHT_MS = 6000;
const POLL_MS = 3000;
const TILTS = [-3, 0, 3];

export default function CamWallPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const key = new URLSearchParams(useSearch()).get("k") ?? "";
  usePageTitle("ACCESS CAM Wall");

  // A failed poll keeps the last good data, so the TV never shows an error
  const { data } = useQuery<{ items: CamItem[]; total: number }>({
    queryKey: ["cam-wall", slug],
    queryFn: async () => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}/media?all=1`);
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

  const [qr, setQr] = useState("");
  const showQr = !!info?.validKey;
  useEffect(() => {
    if (!showQr) return setQr("");
    const link = `${window.location.origin}/cam/${slug}?k=${encodeURIComponent(key)}`;
    QRCode.toDataURL(link, { width: 600, margin: 1 }).then(setQr).catch(() => {});
  }, [showQr, slug, key]);

  const { cards, spotlight } = useShow(data?.items);
  useWakeLock();

  const backdrop = spotlight ?? cards[1] ?? cards[0];
  const empty = !data?.items.length;

  return (
    <div className="fixed inset-0 overflow-hidden cursor-none text-white bg-[#050505] flex flex-col">
      {/* The room glows with the colours of the shot in the middle */}
      <AnimatePresence>
        {backdrop && (
          <motion.div
            key={backdrop.id}
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url(${camImage(backdrop.id, "thumb")})`, filter: "blur(6vh) saturate(1.6)", scale: 1.25 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.35 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.5 }}
          />
        )}
      </AnimatePresence>

      <header className="relative flex items-end justify-between" style={{ padding: "2.5vh 3vw 0" }}>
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
            <span className="text-white/80" style={{ fontSize: "1.8vh" }}>
              <b className="text-white" style={{ fontFamily: CAM_FONT, fontSize: "4.5vh", marginRight: "0.4vw" }}>{data.total}</b>
              shots tonight
            </span>
          )}
          {info?.open && (
            <motion.span
              className="text-[#ff3b30] font-bold tracking-[0.3em]"
              style={{ fontSize: "1.8vh" }}
              animate={{ opacity: [1, 0.35, 1] }}
              transition={{ duration: 1.8, repeat: Infinity }}
            >
              ● LIVE
            </motion.span>
          )}
        </div>
      </header>

      {empty ? (
        <div className="relative flex-1 flex flex-col items-center justify-center text-center">
          {qr && <img src={qr} alt="QR code to join" className="rounded-2xl" style={{ height: "42vh" }} />}
          <p style={{ fontFamily: CAM_FONT, fontSize: "9vh", marginTop: "3vh", lineHeight: 1 }}>
            {qr ? "SCAN TO JOIN THE ACCESS CAM" : "THE ACCESS CAM"}
          </p>
          <p className="text-[#e6bf5c] uppercase tracking-[0.35em]" style={{ fontSize: "2.2vh", marginTop: "1.5vh" }}>
            Your shots · live on this screen
          </p>
        </div>
      ) : (
        <>
          <div className="relative flex-1 min-h-0 flex items-center justify-center" style={{ gap: "3vw", perspective: "200vh" }}>
            {cards.map((item, slot) => (
              // A fixed-width column per card, so the others don't jump while one is swapping
              <div key={slot} style={{ width: "45vh", transform: slot === 1 && cards.length === 3 ? "scale(1.07)" : undefined, zIndex: slot === 1 ? 1 : 0 }}>
                <AnimatePresence mode="wait">
                  {item && (
                    <motion.div
                      key={item.id}
                      initial={{ opacity: 0, rotateY: -80, rotate: 0, y: 40 }}
                      animate={{ opacity: 1, rotateY: 0, rotate: TILTS[slot], y: [0, -8, 0] }}
                      exit={{ opacity: 0, rotateY: 80, scale: 0.9, transition: { duration: 0.35 } }}
                      transition={{ duration: 0.7, y: { duration: 5 + slot, repeat: Infinity, ease: "easeInOut" } }}
                    >
                      <Card item={item} height="60vh" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </div>

          {qr && (
            <footer className="relative flex items-center justify-center" style={{ gap: "1.5vw", paddingBottom: "2.5vh" }}>
              <img src={qr} alt="QR code to join" className="rounded-lg" style={{ height: "15vh", width: "15vh" }} />
              <div>
                <p className="leading-none" style={{ fontFamily: CAM_FONT, fontSize: "5.5vh" }}>SCAN TO JOIN THE ACCESS CAM</p>
                <p className="text-[#e6bf5c] uppercase tracking-[0.3em]" style={{ fontSize: "1.7vh", marginTop: "0.8vh" }}>
                  Take a photo · see it on this screen
                </p>
              </div>
            </footer>
          )}
        </>
      )}

      <AnimatePresence>
        {spotlight && (
          <motion.div
            key={spotlight.id}
            className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/80"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.p
              className="text-black font-bold uppercase tracking-[0.4em] rounded-full"
              style={{ background: CAM_GRADIENT, fontSize: "2.4vh", padding: "0.8vh 2vw", marginBottom: "2vh" }}
              initial={{ y: -40 }}
              animate={{ y: 0 }}
            >
              Just in
            </motion.p>
            <motion.div
              initial={{ scale: 0.3, rotate: -14 }}
              animate={{ scale: 1, rotate: 0 }}
              exit={{ scale: 0.6, y: 80 }}
              transition={{ type: "spring", stiffness: 160, damping: 17 }}
            >
              <Card item={spotlight} height="74vh" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** One shot with who posted it underneath. */
function Card({ item, height }: { item: CamItem; height: string }) {
  // Older 9:16 shots are narrower, so each card takes its own shape
  const aspectRatio = item.ratio === "9x16" ? "9 / 16" : "3 / 4";
  const media = "mx-auto block rounded-[1.2vh] shadow-[0_2vh_6vh_rgba(0,0,0,0.7)]";
  return (
    <figure>
      {item.type === "video" ? (
        <video src={camImage(item.id, "display")} poster={camImage(item.id, "thumb")} muted autoPlay loop playsInline className={media} style={{ height, aspectRatio }} />
      ) : (
        <img src={camImage(item.id, "display")} alt="" className={media} style={{ height, aspectRatio }} />
      )}
      <figcaption className="text-center" style={{ height: "7vh", paddingTop: "1.2vh" }}>
        {item.displayName && (
          <p className="truncate leading-none" style={{ fontFamily: CAM_FONT, fontSize: "3.6vh" }}>{item.displayName}</p>
        )}
        {item.caption && (
          <p className="truncate text-[#e6bf5c]" style={{ fontSize: "1.9vh", marginTop: "0.5vh" }}>“{item.caption}”</p>
        )}
      </figcaption>
    </figure>
  );
}

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Decides what is on screen: up to three cards drawn from a shuffled deck (so
 * everything gets a turn before anything repeats), plus a spotlight for each
 * new arrival.
 */
function useShow(items: CamItem[] | undefined) {
  const [slots, setSlots] = useState<(string | undefined)[]>([]);
  const [spotlightId, setSpotlightId] = useState<string>();
  const [queue, setQueue] = useState<string[]>([]);
  const itemsRef = useRef<CamItem[]>([]);
  itemsRef.current = items ?? [];
  const seen = useRef<Set<string> | null>(null);
  const deck = useRef<string[]>([]);
  const nextSlot = useRef(0);

  const draw = useRef((onScreen: (string | undefined)[]): string | undefined => {
    const live = itemsRef.current.map((i) => i.id);
    for (let pass = 0; pass < 2; pass++) {
      while (deck.current.length) {
        const id = deck.current.pop()!;
        if (live.includes(id) && !onScreen.includes(id)) return id;
      }
      deck.current = shuffle(live);
    }
    return undefined;
  }).current;

  const ids = itemsRef.current.map((i) => i.id).join();
  useEffect(() => {
    if (!items) return;
    if (seen.current) {
      const fresh = items.filter((i) => !seen.current!.has(i.id)).map((i) => i.id).reverse();
      if (fresh.length) setQueue((q) => [...q, ...fresh].slice(-5)); // a rush shouldn't back up for minutes
    }
    seen.current = new Set([...Array.from(seen.current ?? []), ...items.map((i) => i.id)]);
    // Fill empty places, and drop anything that has been hidden or deleted
    setSlots((current) => {
      const next = Array.from({ length: Math.min(3, items.length) }, (_, i) =>
        items.some((item) => item.id === current[i]) ? current[i] : undefined,
      );
      next.forEach((id, i) => { if (!id) next[i] = draw(next); });
      return next;
    });
  }, [ids]);

  useEffect(() => {
    if (spotlightId || !queue.length) return;
    setSpotlightId(queue[0]);
    setQueue((q) => q.slice(1));
  }, [queue, spotlightId]);

  useEffect(() => {
    if (!spotlightId) return;
    const t = setTimeout(() => setSpotlightId(undefined), SPOTLIGHT_MS);
    return () => clearTimeout(t);
  }, [spotlightId]);

  useEffect(() => {
    if (spotlightId) return;
    const t = setInterval(() => {
      if (itemsRef.current.length <= 3) return;
      setSlots((current) => {
        const slot = nextSlot.current % current.length;
        const id = draw(current);
        if (!id) return current;
        nextSlot.current++;
        return current.map((old, i) => (i === slot ? id : old));
      });
    }, SWAP_MS);
    return () => clearInterval(t);
  }, [spotlightId, draw]);

  const find = (id: string | undefined) => items?.find((i) => i.id === id);
  return { cards: slots.map(find), spotlight: find(spotlightId) };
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

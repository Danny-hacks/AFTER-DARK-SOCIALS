// ACCESS CAM gallery — live during the night, the recap album afterwards.
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Loader2, Play, Search, Share2, X } from "lucide-react";
import { camImage, type CamInfo, type CamItem } from "@shared/cam";
import { CAM_FONT, CAM_GRADIENT, saveMedia, timeAgo } from "@/lib/cam";
import { usePageTitle } from "@/hooks/use-page-title";
import { useToast } from "@/hooks/use-toast";

interface Media {
  items: CamItem[];
  total: number;
}

/**
 * Random order that stays put while the page is open. Anything posted after you
 * arrived goes to the top so you can spot it.
 */
function useShuffled(items: CamItem[]) {
  const rank = useRef(new Map<string, number>());
  const loaded = useRef(false);
  const arrivals = useRef(0);
  // Oldest first, so the newest arrival ends up in front
  for (let i = items.length - 1; i >= 0; i--) {
    const { id } = items[i];
    if (!rank.current.has(id)) rank.current.set(id, loaded.current ? -++arrivals.current : Math.random());
  }
  if (items.length) loaded.current = true;
  return [...items].sort((a, b) => rank.current.get(a.id)! - rank.current.get(b.id)!);
}

export default function CamGalleryPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const sharedId = new URLSearchParams(useSearch()).get("photo");
  usePageTitle("ACCESS CAM Gallery");

  const { data: info } = useQuery<CamInfo>({
    queryKey: ["cam-info", slug, ""],
    queryFn: async () => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
  });

  const { data, isLoading, isError } = useQuery<Media>({
    queryKey: ["cam-gallery", slug],
    queryFn: async () => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}/media?all=1`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
    refetchInterval: 8000,
  });

  const all = useShuffled(data?.items ?? []);
  const total = data?.total ?? 0;

  // Everyone who put a name on a shot, busiest first
  const people = new Map<string, { name: string; count: number }>();
  for (const { displayName } of all) {
    if (!displayName) continue;
    const key = displayName.toLowerCase();
    const person = people.get(key) ?? { name: displayName, count: 0 };
    person.count++;
    people.set(key, person);
  }
  const names = Array.from(people.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase().replace(/^@/, "");
  const items = wanted ? all.filter((i) => i.displayName?.toLowerCase().includes(wanted)) : all;
  const suggestions = wanted ? names.filter((p) => p.name.toLowerCase().includes(wanted)) : names;

  const [openId, setOpenId] = useState<string | null>(sharedId);

  return (
    <div className="min-h-screen bg-black text-white px-3 sm:px-6 pb-16">
      <header className="pt-8 pb-6 max-w-7xl mx-auto">
        <Link href="/access" className="text-white/70 hover:text-white text-[11px] uppercase tracking-[0.25em]">← ACCESS</Link>
        <div className="flex items-end justify-between gap-4 mt-4">
          <div>
            <h1 className="text-5xl sm:text-7xl leading-none" style={{ fontFamily: CAM_FONT }}>ACCESS CAM</h1>
            <p className="text-[#e6bf5c] text-[11px] uppercase tracking-[0.3em] mt-2">
              {[info?.date, info?.venue].filter(Boolean).join(" · ")}
            </p>
          </div>
          {info?.open && <span className="text-[#ff3b30] text-xs font-bold tracking-[0.3em]">● LIVE</span>}
        </div>
        <div className="h-0.5 w-40 mt-3" style={{ background: CAM_GRADIENT }} />
        {info?.open && <p className="text-white text-sm mt-4">Scan the QR code at the venue to add your own shots.</p>}
        {total > 0 && <p className="text-white/70 text-sm mt-4">{total} {total === 1 ? "shot" : "shots"}</p>}

        {names.length > 0 && (
          <div className="mt-4">
            <div className="relative max-w-sm">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/60" aria-hidden="true" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find shots by name or @handle"
                aria-label="Find shots by name"
                className="w-full bg-white/10 rounded-full pl-11 pr-11 py-3 text-base placeholder:text-white/50 focus:outline-none focus:ring-1 focus:ring-[#e6bf5c]"
              />
              {search && (
                <button onClick={() => setSearch("")} aria-label="Clear name filter" className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex gap-2 overflow-x-auto pt-3 pb-1">
              <Chip active={!wanted} onClick={() => setSearch("")}>Everyone</Chip>
              {suggestions.map((p) => (
                <Chip key={p.name} active={wanted === p.name.toLowerCase().replace(/^@/, "")} onClick={() => setSearch(p.name)}>
                  {p.name} · {p.count}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </header>

      <div className="max-w-7xl mx-auto">
        {isLoading ? (
          <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-white/65" /></div>
        ) : isError && !all.length ? (
          <p className="text-white/70 text-sm py-16 text-center">This gallery isn't available.</p>
        ) : !all.length ? (
          <p className="text-white/70 text-sm py-16 text-center">Nothing yet. Shots appear here on the night.</p>
        ) : !items.length ? (
          <p className="text-white/70 text-sm py-16 text-center">No shots under that name.</p>
        ) : (
          // Every tile is 3:4; every seventh is shown double size to break up the grid
          <div className="grid grid-flow-dense grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
            {items.map((item, i) => (
              <button
                key={item.id}
                onClick={() => setOpenId(item.id)}
                className={`group relative block aspect-[3/4] overflow-hidden rounded-lg bg-white/5 ${items.length > 4 && i % 7 === 0 ? "col-span-2 row-span-2" : ""}`}
                aria-label={`Open ${item.type}${item.displayName ? ` by ${item.displayName}` : ""}`}
              >
                <img
                  // The big tiles need the sharper picture
                  src={camImage(item.id, items.length > 4 && i % 7 === 0 && item.type === "photo" ? "display" : "thumb")}
                  alt={item.caption ?? ""}
                  loading="lazy"
                  className="w-full h-full object-contain transition-transform duration-500 group-hover:scale-105"
                />
                {item.type === "video" && (
                  <span className="absolute inset-0 m-auto w-11 h-11 rounded-full bg-black/55 flex items-center justify-center">
                    <Play className="w-5 h-5 fill-white ml-0.5" />
                  </span>
                )}
                {item.displayName && (
                  <span className="absolute left-2 top-2 right-2 flex justify-end">
                    <span className="max-w-[60%] truncate rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold">{item.displayName}</span>
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="mt-10 text-center text-xs text-white/70">
        Removal requests: afterdarksocials@gmail.com ·{" "}
        <Link href="/privacy" className="underline">Privacy Policy</Link> ·{" "}
        <Link href="/terms" className="underline">Terms</Link>
      </p>

      {openId && <Lightbox slug={slug} items={items} openId={openId} onChange={setOpenId} />}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold ${active ? "bg-white text-black" : "bg-white/10 text-white"}`}
    >
      {children}
    </button>
  );
}

function Lightbox({ slug, items, openId, onChange }: { slug: string; items: CamItem[]; openId: string; onChange: (id: string | null) => void }) {
  const { toast } = useToast();
  const index = items.findIndex((i) => i.id === openId);
  const item = index >= 0 ? items[index] : undefined;
  const go = (step: number) => {
    const next = items[index + step];
    if (next) onChange(next.id);
  };
  const touchX = useRef<number | null>(null);
  // A shared link may point past the first page; if it won't load as a photo, it's a video
  const [brokenId, setBrokenId] = useState("");
  const isVideo = item ? item.type === "video" : brokenId === openId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onChange(null);
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  });

  async function share() {
    const url = `${window.location.origin}/gallery/${slug}?photo=${openId}`;
    try {
      if (navigator.share) await navigator.share({ title: "ACCESS CAM", url });
      else {
        await navigator.clipboard.writeText(url);
        toast({ title: "Link copied" });
      }
    } catch {}
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? "Video" : "Photo"}
      onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const moved = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(moved) > 50) go(moved < 0 ? 1 : -1);
        touchX.current = null;
      }}
    >
      <div className="flex justify-end p-3">
        <button onClick={() => onChange(null)} aria-label="Close" className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center gap-2 px-2">
        <button onClick={() => go(-1)} disabled={index <= 0} aria-label="Previous" className="hidden sm:block p-3 disabled:opacity-20">
          <ChevronLeft className="w-7 h-7" />
        </button>
        {/* A shared link may point past the first page, so show it by id */}
        {isVideo ? (
          <video
            key={openId}
            src={camImage(openId, "display")}
            poster={camImage(openId, "thumb")}
            controls
            autoPlay
            loop
            playsInline
            className="min-h-0 max-h-full max-w-full"
          />
        ) : (
          <img
            src={camImage(openId, "display")}
            alt={item?.caption ?? ""}
            onError={() => setBrokenId(openId)}
            className="min-h-0 max-h-full max-w-full object-contain"
          />
        )}
        <button onClick={() => go(1)} disabled={index < 0 || index >= items.length - 1} aria-label="Next" className="hidden sm:block p-3 disabled:opacity-20">
          <ChevronRight className="w-7 h-7" />
        </button>
      </div>
      <div className="p-4 text-center">
        {item && (
          <p className="text-sm mb-3">
            {[item.displayName, item.caption && `“${item.caption}”`].filter(Boolean).join(" · ")}
            <span className="block text-white/70 text-xs mt-1">{timeAgo(item.createdAt)}</span>
          </p>
        )}
        <div className="flex gap-3 justify-center">
          <button
            onClick={() => saveMedia(camImage(openId, "display"), `access-cam-${openId.slice(0, 8)}.${isVideo ? "mp4" : "jpg"}`)}
            className="flex items-center gap-2 rounded-full bg-white text-black px-5 py-3 text-xs font-bold uppercase tracking-[0.15em]"
          >
            <Download className="w-4 h-4" /> Save
          </button>
          <button onClick={share} className="flex items-center gap-2 rounded-full bg-white/10 px-5 py-3 text-xs font-bold uppercase tracking-[0.15em]">
            <Share2 className="w-4 h-4" /> Share
          </button>
        </div>
      </div>
    </div>
  );
}

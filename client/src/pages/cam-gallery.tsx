// ACCESS CAM gallery — live during the night, the recap album afterwards.
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Loader2, Play, Share2, X } from "lucide-react";
import { camImage, CAM_RATIOS, type CamInfo, type CamItem } from "@shared/cam";
import { CAM_FONT, CAM_GRADIENT, saveMedia, timeAgo } from "@/lib/cam";
import { usePageTitle } from "@/hooks/use-page-title";
import { useToast } from "@/hooks/use-toast";

interface Page {
  items: CamItem[];
  nextCursor: string | null;
  total: number;
}

function useColumns() {
  const count = () => (window.innerWidth >= 1024 ? 4 : window.innerWidth >= 640 ? 3 : 2);
  const [columns, setColumns] = useState(count);
  useEffect(() => {
    const onResize = () => setColumns(count());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return columns;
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

  const { data, isLoading, isError, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery<Page>({
    queryKey: ["cam-gallery", slug],
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const res = await fetch(`/api/cam/${encodeURIComponent(slug)}/media?limit=30&cursor=${encodeURIComponent(pageParam as string)}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 8000,
  });

  // New posts shift page boundaries, so the same item can briefly be in two
  const items = Array.from(new Map((data?.pages ?? []).flatMap((p) => p.items).map((i) => [i.id, i])).values());
  const total = data?.pages[0]?.total ?? 0;

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && hasNextPage && !isFetchingNextPage && fetchNextPage(),
      { rootMargin: "800px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Masonry: each shot goes to the shortest column, so newest stay on top
  const columnCount = useColumns();
  const columns: CamItem[][] = Array.from({ length: columnCount }, () => []);
  const heights = new Array(columnCount).fill(0);
  for (const item of items) {
    const shortest = heights.indexOf(Math.min(...heights));
    columns[shortest].push(item);
    const ratio = CAM_RATIOS[item.ratio] ?? CAM_RATIOS["9x16"];
    heights[shortest] += ratio.height / ratio.width;
  }

  const [openId, setOpenId] = useState<string | null>(sharedId);

  return (
    <div className="min-h-screen bg-black text-white px-3 sm:px-6 pb-16">
      <header className="pt-8 pb-6">
        <Link href="/access" className="text-white/40 hover:text-white text-[11px] uppercase tracking-[0.25em]">← ACCESS</Link>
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
        {total > 0 && <p className="text-white/40 text-sm mt-4">{total} {total === 1 ? "shot" : "shots"}</p>}
      </header>

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-white/30" /></div>
      ) : isError && !items.length ? (
        <p className="text-white/40 text-sm py-16 text-center">This gallery isn't available.</p>
      ) : !items.length ? (
        <p className="text-white/40 text-sm py-16 text-center">Nothing yet. Shots appear here on the night.</p>
      ) : (
        <div className="flex gap-2 sm:gap-3 items-start">
          {columns.map((column, i) => (
            <div key={i} className="flex-1 min-w-0 space-y-2 sm:space-y-3">
              {column.map((item) => (
                <button key={item.id} onClick={() => setOpenId(item.id)} className="relative block w-full" aria-label={`Open ${item.type}${item.displayName ? ` by ${item.displayName}` : ""}`}>
                  <img
                    src={camImage(item.id, "thumb")}
                    alt={item.caption ?? ""}
                    loading="lazy"
                    className="w-full bg-white/5"
                    style={{ aspectRatio: item.ratio === "3x4" ? "3 / 4" : "9 / 16" }}
                  />
                  {item.type === "video" && (
                    <span className="absolute inset-0 m-auto w-11 h-11 rounded-full bg-black/55 flex items-center justify-center">
                      <Play className="w-5 h-5 fill-white ml-0.5" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div ref={sentinel} className="h-10" />
      {isFetchingNextPage && <Loader2 className="w-5 h-5 animate-spin text-white/30 mx-auto" />}

      {openId && <Lightbox slug={slug} items={items} openId={openId} onChange={setOpenId} />}
    </div>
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
            <span className="block text-white/40 text-xs mt-1">{timeAgo(item.createdAt)}</span>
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

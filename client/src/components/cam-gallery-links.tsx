import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { CAM_FONT, CAM_GRADIENT } from "@/lib/cam";

/** Links to ACCESS CAM galleries. Renders nothing until one has photos. */
export function CamGalleryLinks({ className = "" }: { className?: string }) {
  const { data } = useQuery<{ galleries: { slug: string; name: string; date: string; count: number }[] }>({
    queryKey: ["/api/cam-galleries"],
    staleTime: 60_000,
  });
  if (!data?.galleries.length) return null;
  return (
    <div className={`flex flex-wrap gap-3 ${className}`}>
      {data.galleries.map((g) => (
        <Link key={g.slug} href={`/gallery/${g.slug}`} className="block border border-white/15 hover:border-white/40 transition-colors min-w-[240px]">
          <div className="h-0.5" style={{ background: CAM_GRADIENT }} />
          <div className="flex items-center gap-4 px-5 py-4">
            <Camera className="w-5 h-5 text-[#c9962a] shrink-0" />
            <div>
              <p className="text-white text-2xl leading-none" style={{ fontFamily: CAM_FONT }}>ACCESS CAM</p>
              <p className="text-white/50 text-[11px] mt-1">{g.date} · {g.count} {g.count === 1 ? "photo" : "photos"}</p>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

// Where the "ACCESS CAM" menu link lands. A phone that has already scanned the
// venue QR code goes back to the camera; everyone else sees the gallery.
import { useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import Navbar from "@/components/navbar";
import { CAM_FONT, CAM_GRADIENT, remember } from "@/lib/cam";
import { usePageTitle } from "@/hooks/use-page-title";

export default function CamEntryPage() {
  usePageTitle("ACCESS CAM");
  const [, navigate] = useLocation();
  const { data, isLoading } = useQuery<{ slug: string | null; open: boolean }>({
    queryKey: ["/api/cam-current"],
    staleTime: 0,
  });

  useEffect(() => {
    if (!data?.slug) return;
    const key = remember.get(`cam-key-${data.slug}`);
    navigate(
      data.open && key ? `/cam/${data.slug}?k=${encodeURIComponent(key)}` : `/gallery/${data.slug}`,
      { replace: true },
    );
  }, [data, navigate]);

  return (
    <div className="min-h-screen bg-black text-white">
      <Navbar />
      <div className="min-h-screen flex flex-col items-center justify-center text-center px-6">
        {isLoading || data?.slug ? (
          <Loader2 className="w-6 h-6 animate-spin text-white/65" />
        ) : (
          <>
            <h1 className="text-6xl leading-none" style={{ fontFamily: CAM_FONT }}>ACCESS CAM</h1>
            <div className="h-0.5 w-40 my-4" style={{ background: CAM_GRADIENT }} />
            <p className="text-white/80 text-sm max-w-xs">
              It opens on the night. Scan the QR code at the venue to take photos and videos.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

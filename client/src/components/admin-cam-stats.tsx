// Admin → ACCESS Cam: how many people used the camera and gallery.
import { useQuery } from "@tanstack/react-query";
import { camImage, type CamStats } from "@shared/cam";

const heading = { fontFamily: "'Bebas Neue', Impact, sans-serif" };
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const useCamStats = (eventId: string) =>
  useQuery<CamStats>({
    queryKey: [`/api/admin/cam/${eventId}/stats`],
    staleTime: 0,
    refetchInterval: 15_000,
  });

export function CamStatsPanel({ eventId }: { eventId: string }) {
  const { data, isError } = useCamStats(eventId);
  if (!data) {
    return isError ? <p className="text-white/70 text-sm">Couldn't load the stats.</p> : null;
  }

  const tiles = [
    { name: "Opened the camera", value: data.camera.phones, unit: "phones", note: plural(data.camera.times, "open") },
    { name: "Posted", value: data.posters, unit: "phones", note: plural(data.posts, "post") },
    { name: "Visited the gallery", value: data.gallery.phones, unit: "phones", note: plural(data.gallery.times, "visit") },
    { name: "Views", value: data.view.times, unit: "", note: `by ${plural(data.view.phones, "phone")}` },
    { name: "Saves", value: data.save.times, unit: "", note: `by ${plural(data.save.phones, "phone")}` },
    { name: "Shares", value: data.share.times, unit: "", note: `by ${plural(data.share.phones, "phone")}` },
  ];
  const top = Object.entries(data.media)
    .filter(([, c]) => c.view > 0)
    .sort(([, a], [, b]) => b.view - a.view)
    .slice(0, 5);

  return (
    <section data-testid="cam-stats">
      <p className="text-3xl leading-none mb-4" style={heading}>Stats</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {tiles.map((t) => (
          <div key={t.name} className="border border-white/10 p-4" data-testid={`stat-${t.name}`}>
            <p className="text-[9px] text-[#c9962a]/90 uppercase tracking-[0.25em]">{t.name}</p>
            <p className="text-4xl leading-none mt-2" style={heading}>
              {t.value}
              {t.unit && <span className="text-sm text-white/65 ml-1.5">{t.value === 1 ? "phone" : t.unit}</span>}
            </p>
            <p className="text-white/70 text-xs mt-1">{t.note}</p>
          </div>
        ))}
      </div>
      {top.length > 0 && (
        <div className="mt-5">
          <p className="text-[9px] text-[#c9962a]/90 uppercase tracking-[0.25em] mb-2">Most viewed</p>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {top.map(([id, c]) => (
              <figure key={id} className="w-24 shrink-0">
                <img src={camImage(id, "thumb")} alt="" className="w-full bg-black object-contain" style={{ aspectRatio: "3 / 4" }} />
                <figcaption className="text-xs text-white/80 mt-1">{plural(c.view, "view")}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
      <p className="text-white/60 text-xs mt-3">A "phone" is one browser. Screenshots can't be counted.</p>
    </section>
  );
}

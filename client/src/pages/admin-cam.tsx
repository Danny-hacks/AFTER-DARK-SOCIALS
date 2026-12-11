// Admin → ACCESS Cam: settings, QR code and moderation for one edition.
import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import { Check, Copy, Download, ExternalLink, EyeOff, Loader2, Trash2 } from "lucide-react";
import { AdminLayout } from "@/components/admin-layout";
import { CamStatsPanel, useCamStats } from "@/components/admin-cam-stats";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { camImage, type CamItem, type CamRatio } from "@shared/cam";
import type { AccessEvent, CamSettings } from "@shared/schema";

type Status = "pending" | "approved" | "hidden";
type AdminItem = CamItem & { status: Status; width: number; height: number };

const heading = { fontFamily: "'Bebas Neue', Impact, sans-serif" };
const label = "block text-[9px] text-[#c9962a]/90 uppercase tracking-[0.3em] mb-2";
const input = "w-full bg-black border border-white/15 px-3 py-2 text-white text-sm focus:outline-none focus:border-[#c9962a]";
const button = "inline-flex items-center gap-1.5 border border-white/20 hover:border-white/50 text-white/85 hover:text-white text-[9px] uppercase tracking-[0.15em] font-bold px-3 py-2 transition-colors disabled:opacity-40";

// datetime-local wants "YYYY-MM-DDTHH:mm" in local time
function toLocalInput(value: string | Date | null): string {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminCamPage() {
  return (
    <AdminLayout title="ACCESS Cam">
      {/* Mounted only once signed in, so nothing fetches before that */}
      <CamAdmin />
    </AdminLayout>
  );
}

function CamAdmin() {
  const { eventId } = useParams<{ eventId?: string }>();
  const [, navigate] = useLocation();

  const { data: editions = [] } = useQuery<{ events: AccessEvent[] }, Error, AccessEvent[]>({
    queryKey: ["/api/admin/access/events"],
    select: (d) => d.events ?? [],
  });
  const { data: current } = useQuery<{ eventId: string | null }>({
    queryKey: ["/api/admin/cam/current"],
    enabled: !eventId,
    staleTime: 0,
  });
  useEffect(() => {
    if (!eventId && current?.eventId) navigate(`/admin/cam/${current.eventId}`, { replace: true });
  }, [eventId, current, navigate]);

  if (!eventId) {
    return current && !current.eventId ? (
      <p className="text-white/70 text-sm">Create an edition under ACCESS Events first.</p>
    ) : (
      <Loader2 className="w-5 h-5 animate-spin text-white/65" />
    );
  }

  return (
    <div className="space-y-10">
      <select
        value={eventId}
        onChange={(e) => navigate(`/admin/cam/${e.target.value}`)}
        aria-label="Edition"
        className={`${input} w-auto`}
      >
        {editions.map((e) => (
          <option key={e.id} value={e.id}>{e.name} · {e.date}</option>
        ))}
      </select>
      <Settings key={eventId} eventId={eventId} />
      <CamStatsPanel eventId={eventId} />
      <Moderation key={`m-${eventId}`} eventId={eventId} />
    </div>
  );
}

function Settings({ eventId }: { eventId: string }) {
  const { toast } = useToast();
  const url = `/api/admin/cam/${eventId}`;
  const { data } = useQuery<{ settings: CamSettings; open: boolean; event: AccessEvent }>({
    queryKey: [url],
    staleTime: 0,
    refetchInterval: 30_000,
  });

  const save = useMutation({
    mutationFn: (changes: object) => apiRequest("PATCH", url, changes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [url] });
      toast({ title: "Saved" });
    },
    onError: () => toast({ title: "Failed to save", variant: "destructive" }),
  });

  const settings = data?.settings;
  const camLink = settings ? `${window.location.origin}/cam/${settings.slug}?k=${settings.secret}` : "";
  const wallLink = settings ? `${window.location.origin}/wall/${settings.slug}?k=${settings.secret}` : "";
  const galleryLink = settings ? `${window.location.origin}/gallery/${settings.slug}` : "";

  const [qr, setQr] = useState("");
  useEffect(() => {
    if (camLink) QRCode.toDataURL(camLink, { width: 1200, margin: 2 }).then(setQr);
  }, [camLink]);

  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const savedOpens = toLocalInput(settings?.opensAt ?? null);
  const savedCloses = toLocalInput(settings?.closesAt ?? null);
  useEffect(() => { setOpensAt(savedOpens); }, [savedOpens]);
  useEffect(() => { setClosesAt(savedCloses); }, [savedCloses]);

  if (!data || !settings) return <Loader2 className="w-5 h-5 animate-spin text-white/65" />;

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Link copied" });
    } catch {
      window.prompt("Copy this link", text);
    }
  }

  function downloadPng() {
    const a = document.createElement("a");
    a.href = qr;
    a.download = `access-cam-qr-${settings!.slug}.png`;
    a.click();
  }

  function downloadCard() {
    const pdf = new jsPDF({ unit: "mm", format: "a6" }); // 105 × 148
    pdf.setFillColor(8, 8, 8);
    pdf.rect(0, 0, 105, 148, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(30);
    pdf.text("ACCESS CAM", 52.5, 22, { align: "center" });
    const colors = [[214, 40, 40], [34, 178, 76], [244, 207, 47], [47, 155, 224]];
    colors.forEach(([r, g, b], i) => {
      pdf.setFillColor(r, g, b);
      pdf.rect(22.5 + i * 15, 27, 15, 1, "F");
    });
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(17.5, 36, 70, 70, 3, 3, "F");
    pdf.addImage(qr, "PNG", 20, 38.5, 65, 65);
    pdf.setFontSize(15);
    pdf.text("SCAN. SNAP.", 52.5, 119, { align: "center" });
    pdf.text("SEE IT ON THE BIG SCREEN.", 52.5, 126, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(230, 191, 92);
    pdf.text(`${data!.event.date}${data!.event.venue ? ` · ${data!.event.venue}` : ""}`, 52.5, 137, { align: "center" });
    pdf.save(`access-cam-card-${settings!.slug}.pdf`);
  }

  async function replaceFrame(ratio: CamRatio, file: File) {
    if (file.type !== "image/png") {
      toast({ title: "The frame must be a PNG with a transparent middle", variant: "destructive" });
      return;
    }
    try {
      const res = await apiRequest("POST", "/api/objects/upload", { fileExtension: "png" });
      const { uploadURL, objectPath } = await res.json();
      const put = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": "image/png" } });
      if (!put.ok) throw new Error();
      save.mutate({ [ratio === "9x16" ? "frame9x16Path" : "frame3x4Path"]: objectPath });
    } catch {
      toast({ title: "Frame upload failed", variant: "destructive" });
    }
  }

  const state = data.open
    ? { text: "Open — guests can post", color: "text-green-400" }
    : settings.enabled
      ? { text: "On, but outside its opening hours", color: "text-yellow-400" }
      : { text: "Off", color: "text-white/70" };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <section className="border border-white/10 p-5 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-2xl leading-none" style={heading}>Camera</p>
            <p className={`text-xs mt-1 ${state.color}`}>{state.text}</p>
          </div>
          <button
            onClick={() => save.mutate({ enabled: !settings.enabled })}
            disabled={save.isPending}
            className={`px-5 py-3 text-[10px] uppercase tracking-[0.2em] font-bold ${settings.enabled ? "border border-white/25 text-white" : "bg-[#c9962a] text-black"}`}
          >
            {settings.enabled ? "Turn off" : "Turn on"}
          </button>
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({
              opensAt: opensAt ? new Date(opensAt).toISOString() : null,
              closesAt: closesAt ? new Date(closesAt).toISOString() : null,
            });
          }}
        >
          <div>
            <label className={label} htmlFor="opens">Opens (optional)</label>
            <input id="opens" type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} className={input} />
          </div>
          <div>
            <label className={label} htmlFor="closes">Closes (optional)</label>
            <input id="closes" type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} className={input} />
          </div>
          {(opensAt !== savedOpens || closesAt !== savedCloses) && (
            <button type="submit" className={button}>Save hours</button>
          )}
        </form>
        <label className="flex items-start gap-3 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={settings.autoApprovePhotos}
            onChange={(e) => save.mutate({ autoApprovePhotos: e.target.checked })}
            className="mt-1 accent-[#c9962a]"
          />
          <span>
            Show photos straight away
            <span className="block text-white/70 text-xs">Untick to approve each one before it appears.</span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={settings.autoApproveVideos}
            onChange={(e) => save.mutate({ autoApproveVideos: e.target.checked })}
            className="mt-1 accent-[#c9962a]"
          />
          <span>
            Show videos straight away
            <span className="block text-white/70 text-xs">Unticked, each video waits for your approval below.</span>
          </span>
        </label>
      </section>

      <section className="border border-white/10 p-5">
        <p className="text-2xl leading-none mb-4" style={heading}>QR code &amp; links</p>
        <div className="flex gap-4 items-start mb-4">
          {qr && <img src={qr} alt="QR code for the camera" className="w-28 h-28 bg-white shrink-0" />}
          <div className="flex flex-col gap-2">
            <button onClick={downloadPng} disabled={!qr} className={button}><Download className="w-3 h-3" /> QR image</button>
            <button onClick={downloadCard} disabled={!qr} className={button}><Download className="w-3 h-3" /> Printable card</button>
          </div>
        </div>
        {[
          ["Camera (guests)", camLink],
          ["Live wall (venue TV)", wallLink],
          ["Gallery (public)", galleryLink],
        ].map(([name, link]) => (
          <div key={name} className="flex items-center justify-between gap-2 py-2 border-t border-white/10">
            <span className="text-xs text-white/85">{name}</span>
            <span className="flex gap-2">
              <button onClick={() => copy(link)} className={button}><Copy className="w-3 h-3" /> Copy</button>
              <a href={link} target="_blank" rel="noopener noreferrer" className={button}><ExternalLink className="w-3 h-3" /> Open</a>
            </span>
          </div>
        ))}
        <button
          onClick={() => {
            if (window.confirm("Make a new camera link? Printed QR codes and the TV link will stop working.")) {
              save.mutate({ regenerateSecret: true });
            }
          }}
          className="text-white/65 hover:text-white text-[9px] uppercase tracking-[0.15em] underline mt-3"
        >
          Replace the link
        </button>
      </section>

      <section className="border border-white/10 p-5">
        <p className="text-2xl leading-none mb-1" style={heading}>Frames</p>
        <p className="text-white/70 text-xs mb-4">A transparent PNG, 1080 × 1440. A new frame applies to shots taken from then on.</p>
        <div className="flex gap-4">
          {(["3x4"] as CamRatio[]).map((ratio) => {
            const custom = ratio === "9x16" ? settings.frame9x16Path : settings.frame3x4Path;
            return (
              <div key={ratio} className="flex-1">
                <img
                  src={`/api/cam/${settings.slug}/frame/${ratio}?v=${encodeURIComponent(custom ?? "default")}`}
                  alt={`${ratio} frame`}
                  className="w-full bg-neutral-700 mb-2"
                  style={{ aspectRatio: ratio === "9x16" ? "9 / 16" : "3 / 4" }}
                />
                <label className={`${button} cursor-pointer w-full justify-center`}>
                  Replace {ratio.replace("x", ":")}
                  <input
                    type="file"
                    accept="image/png"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) replaceFrame(ratio, file);
                    }}
                  />
                </label>
                {custom && (
                  <button
                    onClick={() => save.mutate({ [ratio === "9x16" ? "frame9x16Path" : "frame3x4Path"]: null })}
                    className="text-white/65 hover:text-white text-[9px] uppercase tracking-[0.15em] underline mt-2"
                  >
                    Use default
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Moderation({ eventId }: { eventId: string }) {
  const { toast } = useToast();
  const url = `/api/admin/cam/${eventId}/media`;
  const { data, isLoading } = useQuery<{ items: AdminItem[] }>({
    queryKey: [url],
    staleTime: 0,
    refetchInterval: 4000,
  });
  const items = data?.items ?? [];
  const { data: stats } = useCamStats(eventId);
  const [filter, setFilter] = useState<"all" | Status>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const shown = filter === "all" ? items : items.filter((i) => i.status === filter);
  const chosen = shown.filter((i) => selected.has(i.id)).map((i) => i.id);
  const count = (s: Status) => items.filter((i) => i.status === s).length;

  const act = useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: "approved" | "hidden" | "delete" }) =>
      apiRequest("POST", "/api/admin/cam/media/bulk", { ids, action }),
    onSuccess: () => {
      setSelected(new Set());
      queryClient.invalidateQueries({ queryKey: [url] });
    },
    onError: () => toast({ title: "That didn't work — try again", variant: "destructive" }),
  });

  function run(ids: string[], action: "approved" | "hidden" | "delete") {
    if (action === "delete" && !window.confirm(`Delete ${ids.length === 1 ? "this post" : `${ids.length} posts`} for good? The original is deleted too.`)) return;
    act.mutate({ ids, action });
  }

  return (
    <section>
      <div className="flex items-baseline gap-5 flex-wrap mb-4">
        <p className="text-3xl leading-none" style={heading}>Photos &amp; videos</p>
        <p className="text-white/70 text-xs">
          {items.length} total · <span className="text-green-400">{count("approved")} showing</span> ·{" "}
          <span className="text-yellow-400">{count("pending")} waiting</span> · {count("hidden")} hidden
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap mb-4">
        {(["all", "pending", "approved", "hidden"] as const).map((f) => (
          <button
            key={f}
            onClick={() => { setFilter(f); setSelected(new Set()); }}
            className={`px-4 py-2 text-[9px] uppercase tracking-[0.2em] font-bold border ${filter === f ? "bg-[#c9962a] border-[#c9962a] text-black" : "border-white/15 text-white/70"}`}
          >
            {f === "pending" ? "Waiting" : f === "approved" ? "Showing" : f}
          </button>
        ))}
        {shown.length > 0 && (
          <button
            onClick={() => setSelected(chosen.length === shown.length ? new Set() : new Set(shown.map((i) => i.id)))}
            className={button}
          >
            {chosen.length === shown.length ? "Clear selection" : "Select all"}
          </button>
        )}
        {chosen.length > 0 && (
          <>
            <span className="text-white/75 text-xs">{chosen.length} selected</span>
            <button onClick={() => run(chosen, "approved")} className={button}><Check className="w-3 h-3" /> Approve</button>
            <button onClick={() => run(chosen, "hidden")} className={button}><EyeOff className="w-3 h-3" /> Hide</button>
            <button onClick={() => run(chosen, "delete")} className={button}><Trash2 className="w-3 h-3" /> Delete</button>
          </>
        )}
      </div>

      {isLoading ? (
        <Loader2 className="w-5 h-5 animate-spin text-white/65" />
      ) : shown.length === 0 ? (
        <p className="text-white/65 text-sm">Nothing here yet.</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
          {shown.map((item) => (
            <div key={item.id} className={`border p-2 ${selected.has(item.id) ? "border-[#c9962a]" : item.status === "pending" ? "border-yellow-400/40" : "border-white/10"}`}>
              <div className="relative">
                {item.type === "video" ? (
                  <video
                    src={camImage(item.id, "display")}
                    poster={camImage(item.id, "thumb")}
                    controls
                    playsInline
                    preload="none"
                    className={`w-full object-contain bg-black ${item.status === "hidden" ? "opacity-35" : ""}`}
                    style={{ aspectRatio: "3 / 4" }}
                  />
                ) : (
                  <img
                    src={camImage(item.id, "thumb")}
                    alt=""
                    loading="lazy"
                    className={`w-full object-contain bg-black ${item.status === "hidden" ? "opacity-35" : ""}`}
                    style={{ aspectRatio: "3 / 4" }}
                  />
                )}
                <input
                  type="checkbox"
                  checked={selected.has(item.id)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (!next.delete(item.id)) next.add(item.id);
                    setSelected(next);
                  }}
                  aria-label="Select"
                  className="absolute top-2 left-2 w-5 h-5 accent-[#c9962a]"
                />
              </div>
              <p className="text-xs text-white/85 truncate mt-2">{item.displayName || "Guest"}</p>
              <p className="text-[11px] text-white/70 truncate h-4">{item.caption}</p>
              <p className="text-[11px] text-[#e6bf5c] mt-1">
                {(["view", "save", "share"] as const)
                  .map((k) => { const n = stats?.media[item.id]?.[k] ?? 0; return `${n} ${k}${n === 1 ? "" : "s"}`; })
                  .join(" · ")}
              </p>
              <div className="flex gap-1.5 mt-2 flex-wrap">
                {item.status !== "approved" && (
                  <button onClick={() => run([item.id], "approved")} className="bg-[#c9962a] text-black text-[9px] uppercase tracking-[0.1em] font-bold px-2.5 py-2">Approve</button>
                )}
                {item.status !== "hidden" && (
                  <button onClick={() => run([item.id], "hidden")} className={button}>Hide</button>
                )}
                <button onClick={() => run([item.id], "delete")} aria-label="Delete" className={button}><Trash2 className="w-3 h-3" /></button>
              </div>
              <div className="flex gap-3 mt-2 text-[10px]">
                <a href={`/api/admin/cam/media/${item.id}/original`} className="text-[#c9962a] underline" title={`${item.width} × ${item.height}, no frame`}>Original</a>
                <a href={`${camImage(item.id, "display")}?download=1`} className="text-white/70 underline">With frame</a>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

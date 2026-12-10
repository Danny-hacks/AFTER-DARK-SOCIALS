import { useMemo, useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence } from "framer-motion";
import { SiWhatsapp } from "react-icons/si";
import { ChevronDown, Play, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { PassportCard } from "@/components/passport-card";
import { CountdownTimer } from "@/components/countdown-timer";
import { eventStartTime } from "@shared/eventTime";
import type { PassFields } from "@/components/passport-card";
import { MediaLightbox } from "@/components/media-lightbox";
import { CamGalleryLinks } from "@/components/cam-gallery-links";
import { LegalNote } from "@/components/legal-note";
import { ACCESS_AREAS, ACCESS_AREA_LABELS, type AccessArea, type AccessEvent, type GalleryPhoto } from "@shared/schema";
import {
  accessTicketTypeFullLabel,
  accessTicketTypeTotal,
  isOnSale,
  isSoloType, soloPassCount,
  type AccessTicketTypeWithAvailability,
} from "@shared/accessTickets";
import { queryClient } from "@/lib/queryClient";

// ─── Constants ────────────────────────────────────────────────────────────────
const ADMIN_PHONE = "23055151185";
const R2 = "https://pub-0b879285061a49e498441ce2f868eb74.r2.dev/homepage%20pictures";
// Fallback defaults, used only until an ACCESS event is created in the admin,
// or when a specific field (lineup, early-bird pricing) is left unset on it.
// The poster fallback is a generic crowd shot, not a real poster graphic —
// admin should upload the actual poster per edition in Admin → ACCESS Events.
const DEFAULT_POSTER_URL = "https://pub-0b879285061a49e498441ce2f868eb74.r2.dev/homepage%20pictures/Serge_53.jpg";
const DEFAULT_BANNER_URL = `${R2}/Serge_59.jpg`;
const DEFAULT_DATE = "Friday 3 July 2026";
const DEFAULT_VENUE = "Club Sixty Nine";
const DEFAULT_TIME = "Doors Open 8PM";
const DEFAULT_EARLY_BIRD_PRICE = 350;
const DEFAULT_REGULAR_PRICE = 500;

interface LineupEntry {
  name: string;
  origin: string;
  genres: string;
}

function parseLineup(json: string | null | undefined): LineupEntry[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const AREA_BLURBS: Record<AccessArea, string> = {
  vip_lounge: "The best seats in the house. Entry tickets only.",
  terrace: "Open air, close to the action. Entry tickets only.",
  bar_area: "Right by the bar. Entry tickets only.",
};

function priceLine(t: AccessTicketTypeWithAvailability): string {
  return t.pricingMode === "per_person"
    ? `MUR ${t.price.toLocaleString()} per person`
    : `MUR ${t.price.toLocaleString()} per table`;
}

function totalLine(t: AccessTicketTypeWithAvailability): string {
  if (t.pricingMode !== "per_person") {
    return `MUR ${t.price.toLocaleString()} total · up to ${t.maxGuests} guests`;
  }
  if (t.minGuests === t.maxGuests) {
    return `MUR ${(t.price * t.maxGuests).toLocaleString()} total · ${t.maxGuests} guests`;
  }
  return `MUR ${(t.price * t.minGuests).toLocaleString()}–${(t.price * t.maxGuests).toLocaleString()} · ${t.minGuests}–${t.maxGuests} guests`;
}

interface GuestData {
  name: string;
  photo: string;
  phone: string;
  passId: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function pad(n: number, l: number) {
  return String(n).padStart(l, "0");
}
function rndId() {
  return "ACC-" + pad(Math.floor(Math.random() * 99999), 5);
}

// ─── Main component ───────────────────────────────────────────────────────────
export function AccessPassport() {
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedArea, setSelectedArea] = useState<AccessArea | null>(null);
  const [guests, setGuests] = useState<GuestData[]>([]);
  const [activeGuest, setActiveGuest] = useState<number>(0);
  const [sending, setSending] = useState(false);
  const fileRefs = useRef<(HTMLInputElement | null)[]>([]);
  const { toast } = useToast();

  const { data: currentEventData, isLoading: eventLoading } = useQuery<{ success: boolean; event: AccessEvent | null }>({
    queryKey: ["/api/access/current"],
  });
  const currentEvent = currentEventData?.event ?? null;
  const posterUrl = currentEvent?.posterUrl || DEFAULT_POSTER_URL;
  const bannerUrl = currentEvent?.bannerUrl || DEFAULT_BANNER_URL;
  const eventDate = currentEvent?.date || DEFAULT_DATE;
  const eventVenue = currentEvent?.venue || DEFAULT_VENUE;
  const eventTime = currentEvent?.time || DEFAULT_TIME;
  const eventName = currentEvent?.name?.trim() || "ACCESS";
  const eventDescription = currentEvent?.description?.trim() || "";
  const eventCollaborators = currentEvent?.collaborators?.trim() || "";
  // Best-effort year for the banner caption — falls back to no year rather
  // than a hardcoded one when the admin's free-text date doesn't parse.
  const eventYear = (() => {
    const parsed = new Date(eventDate);
    return isNaN(parsed.getTime()) ? "" : String(parsed.getFullYear());
  })();
  const lineup = parseLineup(currentEvent?.lineupJson);
  // Countdown to doors — only while it's still in the future. Re-checked
  // every minute so it disappears on its own once doors open.
  const doorsOpen = useMemo(
    () => (currentEvent?.date ? eventStartTime(currentEvent.date, currentEvent.time) : null),
    [currentEvent?.date, currentEvent?.time],
  );
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const showCountdown = !!doorsOpen && doorsOpen.getTime() > nowTick;
  const earlyBirdPrice = currentEvent?.earlyBirdPrice ?? DEFAULT_EARLY_BIRD_PRICE;
  const regularPrice = currentEvent?.regularPrice ?? DEFAULT_REGULAR_PRICE;

  // General entry state — early-bird pricing is entirely driven by this
  // edition's own deadline; no deadline configured means it's simply off.
  const earlyBird = !!currentEvent?.earlyBirdDeadline && new Date() < new Date(currentEvent.earlyBirdDeadline);
  const earlyBirdDeadlineLabel = currentEvent?.earlyBirdDeadline
    ? new Date(currentEvent.earlyBirdDeadline).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })
    : "";
  const [geName, setGeName] = useState("");
  const [gePhone, setGePhone] = useState("");
  const [sendingGeneral, setSendingGeneral] = useState(false);

  // ── Past Editions gallery (admin-managed, Admin → ACCESS Gallery) ──
  const { data: allGalleryItems = [], isLoading: galleryLoading } = useQuery<{ success: boolean; photos: GalleryPhoto[] }, Error, GalleryPhoto[]>({
    queryKey: ["/api/gallery"],
    select: (data) => data.photos ?? [],
  });
  const galleryItems = useMemo(() => allGalleryItems.filter((p) => p.section === "access"), [allGalleryItems]);
  // "All" shows everything in a random order (shuffled once per visit);
  // each night's tab keeps the admin's order.
  const shuffledGallery = useMemo(() => {
    const arr = [...galleryItems];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, [galleryItems]);
  const [galleryTab, setGalleryTab] = useState<"photos" | "videos">("photos");
  const [galleryEdition, setGalleryEdition] = useState<string>("all");
  const galleryFiltered = useMemo(
    () =>
      (galleryEdition === "all" ? shuffledGallery : galleryItems.filter((p) => p.eventId === galleryEdition))
        .filter((p) => (p.type === "video") === (galleryTab === "videos")),
    [galleryItems, shuffledGallery, galleryEdition, galleryTab],
  );
  const GALLERY_PAGE_SIZE = 8;
  const [galleryVisibleCount, setGalleryVisibleCount] = useState(GALLERY_PAGE_SIZE);
  const [galleryLightboxIndex, setGalleryLightboxIndex] = useState<number | null>(null);
  const galleryDisplayed = galleryFiltered.slice(0, galleryVisibleCount);
  const galleryHasMore = galleryVisibleCount < galleryFiltered.length;
  const selectGalleryEdition = (id: string) => {
    setGalleryEdition(id);
    setGalleryVisibleCount(GALLERY_PAGE_SIZE);
    setGalleryLightboxIndex(null);
  };
  const selectGalleryTab = (tab: "photos" | "videos") => {
    setGalleryTab(tab);
    setGalleryVisibleCount(GALLERY_PAGE_SIZE);
    setGalleryLightboxIndex(null);
  };
  const openGalleryLightbox = (idx: number) => setGalleryLightboxIndex(idx);
  const closeGalleryLightbox = () => setGalleryLightboxIndex(null);
  const prevGalleryItem = () => setGalleryLightboxIndex((i) => i !== null ? (i - 1 + galleryFiltered.length) % galleryFiltered.length : null);
  const nextGalleryItem = () => setGalleryLightboxIndex((i) => i !== null ? (i + 1) % galleryFiltered.length : null);

  // Editions whose date has already passed — the hero/RSVP section above
  // only ever shows the current upcoming edition, so a past one still needs
  // somewhere to list its name/date/venue instead of just vanishing.
  const { data: pastAccessEvents = [] } = useQuery<{ success: boolean; events: AccessEvent[] }, Error, AccessEvent[]>({
    queryKey: ["/api/access/past"],
    select: (data) => data.events ?? [],
  });

  // Gallery tabs for every edition that has at least one item, newest first.
  const galleryEditions = useMemo(() => {
    const known = [...(currentEvent ? [currentEvent] : []), ...pastAccessEvents];
    return known
      .filter((ev, i) => known.findIndex((k) => k.id === ev.id) === i)
      .filter((ev) => galleryItems.some((p) => p.eventId === ev.id))
      .sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0))
      .map((ev) => ({ id: ev.id, label: ev.date ? `${ev.name} · ${ev.date}` : ev.name }));
  }, [currentEvent, pastAccessEvents, galleryItems]);

  // Client-side route changes (wouter) don't trigger the browser's native
  // scroll-to-hash behavior the way a full page load does, so a link like
  // /access#past-editions needs a manual nudge once this page has mounted.
  useEffect(() => {
    if (typeof window === "undefined" || !window.location.hash) return;
    const el = document.querySelector(window.location.hash);
    if (el) requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth" }));
  }, []);

  // Table options for the current edition — set up per edition in
  // Admin → ACCESS Events → Tables, grouped into areas.
  const { data: ticketTypes = [] } = useQuery<
    { success: boolean; ticketTypes: AccessTicketTypeWithAvailability[] },
    Error,
    AccessTicketTypeWithAvailability[]
  >({
    queryKey: ["/api/access/ticket-types"],
    select: (data) => data.ticketTypes ?? [],
    staleTime: 30_000,
  });
  // Solo Entry options (e.g. "Bring your own mask" / "Mask at the gate") and
  // tables come from the same list; options past their "available until"
  // time are hidden.
  const onSaleTypes = ticketTypes.filter((t) => isOnSale(t));
  const soloOptions = onSaleTypes.filter(isSoloType);
  const tableTypes = onSaleTypes.filter((t) => !isSoloType(t));
  const [soloOptionId, setSoloOptionId] = useState<string | null>(null);
  const selectedSolo =
    soloOptions.find((t) => t.id === soloOptionId && t.available > 0) ?? soloOptions.find((t) => t.available > 0) ?? null;
  const entryNote = currentEvent?.entryNote?.trim() || "";

  // Group option: guest 1 is the booker (name field above), the rest are here.
  const groupSize = selectedSolo ? soloPassCount(selectedSolo) : 1;
  const [groupNames, setGroupNames] = useState<string[]>([]);
  const [activeGroupGuest, setActiveGroupGuest] = useState(0);
  const groupGuestName = (i: number) => (i === 0 ? geName : groupNames[i - 1] ?? "");
  const previewGuest = Math.min(activeGroupGuest, groupSize - 1);

  const areasWithTables = ACCESS_AREAS.filter((a) => tableTypes.some((t) => t.area === a));
  const activeArea: AccessArea | null =
    selectedArea && areasWithTables.includes(selectedArea) ? selectedArea : areasWithTables[0] ?? null;
  const areaTypes = tableTypes.filter((t) => t.area === activeArea);
  const allTablesSoldOut = tableTypes.length > 0 && tableTypes.every((t) => t.available <= 0);

  const selectedConfig = ticketTypes.find((t) => t.id === selectedTableId) ?? null;
  const selectedTotal = selectedConfig ? accessTicketTypeTotal(selectedConfig, guests.length) : 0;

  function selectTable(t: AccessTicketTypeWithAvailability) {
    setSelectedTableId(t.id);
    setActiveGuest(0);
    // Per-table pricing books out to the full table; per-person starts at
    // the minimum and the customer can add guests up to the maximum.
    const count = t.pricingMode === "per_person" ? t.minGuests : t.maxGuests;
    const newGuests: GuestData[] = Array.from(
      { length: count },
      (_, i) => guests[i] ?? { name: "", photo: "", phone: "", passId: rndId() },
    );
    setGuests(newGuests);
  }

  function selectArea(area: AccessArea) {
    setSelectedArea(area);
    if (selectedConfig && selectedConfig.area !== area) {
      setSelectedTableId(null);
      setGuests([]);
    }
  }

  function setGuestCount(count: number) {
    setGuests((prev) => {
      const next = prev.slice(0, count);
      while (next.length < count) next.push({ name: "", photo: "", phone: "", passId: rndId() });
      return next;
    });
    setActiveGuest((i) => Math.min(i, count - 1));
  }

  function updateGuest(index: number, patch: Partial<GuestData>) {
    setGuests((prev) => prev.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  }

  function handlePhoto(index: number, file: File) {
    const reader = new FileReader();
    reader.onload = (ev) => updateGuest(index, { photo: ev.target?.result as string });
    reader.readAsDataURL(file);
  }

  async function handleGeneralEntryWA() {
    if (!geName.trim()) {
      toast({ title: "Please enter your name", variant: "destructive" });
      return;
    }

    // Open the tab synchronously, before the request below — mobile browsers
    // revoke "this came from a tap" permission the moment we await anything.
    if (soloOptions.length > 0 && !selectedSolo) {
      toast({ title: "Solo Entry is sold out", variant: "destructive" });
      return;
    }
    const names = Array.from({ length: groupSize }, (_, i) => groupGuestName(i).trim());
    const unnamed = names.findIndex((n) => !n);
    if (unnamed !== -1) {
      setActiveGroupGuest(unnamed);
      toast({ title: `Please fill in the name for Guest ${unnamed + 1}`, variant: "destructive" });
      return;
    }
    if (groupSize > 1 && gePhone.replace(/\D/g, "").length < 7) {
      toast({ title: "Please add your WhatsApp number", description: "We send your group's passes to it once payment is confirmed.", variant: "destructive" });
      return;
    }
    const waWindow = window.open("", "_blank");

    setSendingGeneral(true);
    const guestsBody = names.map((name, i) => ({ name, phone: i === 0 ? gePhone.trim() : "" }));
    try {
      const res = await fetch("/api/access/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          selectedSolo ? { ticketTypeId: selectedSolo.id, guests: guestsBody } : { tableType: "single_entry", guests: guestsBody },
        ),
      });
      // A chosen option can sell out or end between page load and tap —
      // tell them instead of sending a WhatsApp request we can't honour.
      if (selectedSolo && !res.ok) {
        const err = await res.json().catch(() => ({}));
        waWindow?.close();
        setSendingGeneral(false);
        queryClient.invalidateQueries({ queryKey: ["/api/access/ticket-types"] });
        toast({ title: err.error || "That option is no longer available", description: "Please pick another option.", variant: "destructive" });
        return;
      }
    } catch {}
    queryClient.invalidateQueries({ queryKey: ["/api/access/ticket-types"] });

    const tierLabel = selectedSolo
      ? `${selectedSolo.label} — MUR ${selectedSolo.price.toLocaleString()}`
      : earlyBird ? `Solo Entry (Early Bird) MUR ${earlyBirdPrice}` : `Solo Entry MUR ${regularPrice}`;
    const people = groupSize;
    const ticketName = people > 1 ? `a group ticket for ${people} people` : "a Solo Entry ticket";
    const nameLines = people > 1
      ? `Guests:\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}`
      : `Name: ${names[0]}`;
    const msg =
      `Hi, I'd like to reserve ${ticketName} for ACCESS on ${eventDate} at ${eventVenue}.\n\n` +
      `Ticket: ${tierLabel}\n` +
      `${nameLines}\n` +
      `Phone: ${gePhone.trim() || "—"}\n\n` +
      `Looking forward to hearing from you.`;
    const waUrl = `https://wa.me/${ADMIN_PHONE}?text=${encodeURIComponent(msg)}`;
    if (waWindow) {
      waWindow.location.href = waUrl;
    } else {
      window.open(waUrl, "_blank");
    }

    setSendingGeneral(false);
    toast({ title: "Request received", description: people > 1
      ? `We'll confirm your ${people} passes via WhatsApp once payment is complete.`
      : "We'll confirm your Solo Entry pass via WhatsApp once payment is complete." });
  }

  async function sendAllPasses() {
    if (!selectedConfig) return;

    const unfilled = guests.findIndex((g) => !g.name.trim());
    if (unfilled !== -1) {
      setActiveGuest(unfilled);
      toast({ title: `Please fill in the name for Guest ${unfilled + 1}`, variant: "destructive" });
      return;
    }
    // Guest 1 is the person booking — all the table's passes are sent to them.
    if (guests[0].phone.replace(/\D/g, "").length < 7) {
      setActiveGuest(0);
      toast({ title: "Please add your WhatsApp number", description: "We send your table's passes to it once payment is confirmed.", variant: "destructive" });
      return;
    }

    // Open the tab synchronously, before the request below — mobile browsers
    // (Safari especially) revoke "this came from a tap" permission the
    // moment we await anything, so opening after the fetch gets silently
    // blocked. Navigating an already-open window afterward isn't blocked.
    const waWindow = window.open("", "_blank");

    setSending(true);
    try {
      await fetch("/api/access/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticketTypeId: selectedConfig.id,
          guests: guests.map(({ name, phone }) => ({ name, phone })),
        }),
      });
    } catch {}
    queryClient.invalidateQueries({ queryKey: ["/api/access/ticket-types"] });

    const guestLines = guests
      .map((g, i) => {
        const parts = [`${i + 1}. ${g.name.toUpperCase()}`];
        if (g.phone) parts.push(g.phone);
        return parts.join(" \u2014 ");
      })
      .join("\n");

    const adminMsg =
      `NEW ACCESS RESERVATION\n\n` +
      `Area: ${ACCESS_AREA_LABELS[selectedConfig.area as AccessArea] ?? selectedConfig.area}\n` +
      `Table: ${selectedConfig.label}\n` +
      `Price: ${priceLine(selectedConfig)} \u00b7 MUR ${selectedTotal.toLocaleString()} total (${guests.length} guests)\n` +
      `Date: ${eventDate}\n` +
      `Venue: ${eventVenue}\n` +
      `Note: Entry tickets only \u2014 no drinks included\n\n` +
      `Guests (${guests.length} ${guests.length === 1 ? "person" : "people"}):\n` +
      guestLines +
      `\n\nAwaiting payment confirmation.`;

    const waUrl = `https://wa.me/${ADMIN_PHONE}?text=${encodeURIComponent(adminMsg)}`;
    if (waWindow) {
      waWindow.location.href = waUrl;
    } else {
      window.open(waUrl, "_blank");
    }

    setSending(false);
    toast({
      title: "Reservation request received",
      description: "We will send your passes once payment is confirmed. Please complete your payment via WhatsApp.",
    });
  }

  const labelCls = "block text-[9px] text-[#c9962a]/90 uppercase tracking-[0.3em] mb-2";
  const inputCls = "w-full bg-transparent border-0 border-b border-white/15 text-white placeholder:text-white/45 text-sm px-0 py-3 focus:outline-none focus:border-[#c9962a]/50 transition-colors";

  return (
    <div className="min-h-screen bg-black text-white pt-28">
      {/* ── Section 1: Header ── */}
      <div className="px-5 sm:px-6 lg:px-12 pb-12 border-b border-white/10">
        <div className="flex items-center gap-4 mb-16">
          <span className="w-8 h-px bg-[#c9962a]" />
          <span className="text-[#c9962a] text-[10px] uppercase tracking-[0.35em]">Exclusive Experience</span>
        </div>
        <h1
          className="text-white leading-none mb-6"
          style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "clamp(56px, 10vw, 140px)" }}
        >
          RSVP FOR
          <br />
          <span style={{ background: "linear-gradient(135deg,#c9962a,#f5d76e,#b8860b)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
            ACCESS.
          </span>
        </h1>
        <p className="text-white/70 text-sm leading-relaxed max-w-xl">
          Select your table, enter your group's details, and your passes generate instantly. Send them via WhatsApp and present at the door.
        </p>
      </div>

      {/* Banner + event details only show while there's a real upcoming
          edition — no fallback/default event info once it's past. */}
      {currentEvent && (<>
      {/* ── Section 2: Banner Image (hidden on mobile) ── */}
      <div className="hidden sm:block my-12 px-5 sm:px-6 lg:px-12">
        <div className="relative h-[45vh] sm:h-[55vh] overflow-hidden">
          <img src={bannerUrl} alt="ACCESS experience" className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
          <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent" />
          <p className="absolute bottom-8 left-5 sm:left-6 lg:left-12 text-white/65 text-[9px] uppercase tracking-[0.3em]">{eventName}{eventYear ? ` · ${eventYear}` : ""}</p>
        </div>
      </div>

      {/* ── Section 3: Event Poster + Info ── */}
      <div className="border-b border-white/10 py-12 px-5 sm:px-6 lg:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">
          {/* Poster */}
          <div className="lg:col-span-5 flex justify-center lg:justify-start">
            <img
              src={posterUrl}
              alt="ACCESS event poster"
              className="shadow-2xl w-full max-w-[380px] object-cover"
              loading="lazy"
              onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }}
            />
          </div>

          {/* Event info */}
          <div className="lg:col-span-7">
            <div className="flex items-center gap-3 mb-5">
              <span className="w-6 h-px bg-[#c72d28]" />
              <span className="text-[#c72d28] text-[10px] uppercase tracking-[0.35em]">Upcoming Event</span>
            </div>

            <h2
              className="font-black leading-none mb-2"
              style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "clamp(52px, 8vw, 80px)", background: "linear-gradient(135deg,#c9962a,#f5d76e,#b8860b)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}
            >
              {eventName}
            </h2>
            <p className="text-[#c9962a]/90 text-[11px] uppercase tracking-[0.3em] mb-6">An AFTR Private Social Night</p>
            {eventDescription && (
              <p className="text-white/70 text-sm leading-relaxed mb-6 max-w-lg">{eventDescription}</p>
            )}

            <div className="border-t border-white/10 pt-6 mb-6 space-y-3">
              {[
                ["DATE", eventDate],
                ["VENUE", eventVenue],
                ["TIME", eventTime],
                ["CONTACT", "+230 5515 1185"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline gap-4">
                  <span className="text-[#c9962a] text-[9px] uppercase tracking-[0.25em] w-16 shrink-0">{label}</span>
                  <span className="text-white text-sm font-mono">{value}</span>
                </div>
              ))}
            </div>

            {lineup.length > 0 && (
              <div className="border-t border-white/10 pt-6 mb-6">
                <p className="text-[#c9962a] text-[9px] uppercase tracking-[0.3em] mb-4">DJ Lineup</p>
                <div className="grid grid-cols-2 gap-3">
                  {lineup.map((dj, i) => (
                    <div key={`${dj.name}-${i}`} className="border border-white/8 p-3">
                      <p className="text-white leading-none mb-1" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "18px" }}>{dj.name}</p>
                      {dj.origin && <p className="text-[#c9962a] text-[8px] uppercase tracking-[0.25em] mb-1">{dj.origin}</p>}
                      {dj.genres && <p className="text-white/65 text-[9px]">{dj.genres}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {eventCollaborators && (
              <p className="text-white/65 text-[10px] mb-6">In collaboration with {eventCollaborators}</p>
            )}

            <div className="border-t border-white/10 pt-5 flex items-center gap-3">
              <span className="text-[#c9962a] text-[10px] uppercase tracking-[0.3em]">Reserve Your Table Below</span>
              <ChevronDown className="w-4 h-4 text-[#c9962a] animate-bounce" />
            </div>
          </div>
        </div>
      </div>

      {showCountdown && doorsOpen && (
        <div className="border-b border-white/10 py-14 px-5 sm:px-6 lg:px-12">
          <p className="text-[9px] text-[#c9962a]/90 uppercase tracking-[0.3em] mb-8 text-center">
            Time Until Doors Open · {eventName}
          </p>
          <CountdownTimer targetDate={doorsOpen} accent="gold" />
        </div>
      )}
      </>)}

      {/* ── Reservation content ── */}
      <div className="px-5 sm:px-6 lg:px-12 pb-20 pt-12">
        {!currentEvent ? (
          eventLoading ? null : (
            <div className="border border-white/10 px-8 py-12 text-center max-w-lg mx-auto">
              <div className="font-black text-[#c9962a] mb-3" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "32px" }}>
                NEXT NIGHT COMING SOON
              </div>
              <p className="text-white/70 text-sm">
                There's no upcoming ACCESS night right now. Follow <span className="text-white/80">@afterdarksocials.mu</span> to hear first when the next one opens.
              </p>
            </div>
          )
        ) : (
          <>
            {/* ── Important note (e.g. dress code) ── */}
            {entryNote && (
              <div className="mb-8 border border-[#c72d28]/50 bg-[#c72d28]/10 px-4 py-4 sm:px-5 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-4">
                <span className="text-[#c72d28] text-[10px] uppercase tracking-[0.3em] font-bold shrink-0 sm:pt-0.5">Important</span>
                <p className="text-white text-sm leading-relaxed min-w-0">{entryNote}</p>
              </div>
            )}

            {/* ── General Entry Card ── */}
            <div className="mb-12 border border-white/10 p-6 md:p-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 md:gap-12">
                {/* Left: badge, title, price, notes */}
                {soloOptions.length > 0 ? (
                <div>
                  <span className="text-white/65 text-[9px] uppercase tracking-[0.25em]">Pick your entry</span>
                  <p className="text-white leading-none mt-2 mb-5" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "clamp(28px,5vw,42px)" }}>
                    Solo Entry
                  </p>
                  <div className="space-y-3" role="radiogroup" aria-label="Solo Entry options">
                    {soloOptions.map((opt) => {
                      const soldOut = opt.available <= 0;
                      const active = selectedSolo?.id === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={soldOut}
                          onClick={() => setSoloOptionId(opt.id)}
                          className={`w-full text-left p-4 border transition-colors ${
                            soldOut ? "opacity-40 border-white/10"
                            : active ? "border-[#c9962a] bg-[#c9962a]/5"
                            : "border-white/15 hover:border-[#c9962a]/50"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-start gap-3 min-w-0">
                              <span className={`mt-1 w-3 h-3 rounded-full border shrink-0 ${active ? "border-[#c9962a] bg-[#c9962a]" : "border-white/30"}`} />
                              <div className="min-w-0">
                                <p className="text-white text-sm font-medium leading-snug">{opt.label}</p>
                                {opt.description && (
                                  <p className="text-white/75 text-[12px] leading-relaxed mt-1.5 whitespace-pre-line">{opt.description}</p>
                                )}
                                {soloPassCount(opt) > 1 && (
                                  <p className="text-[#c9962a] text-[9px] uppercase tracking-[0.15em] mt-2">Includes {soloPassCount(opt)} passes</p>
                                )}
                                {opt.availableUntil && !soldOut && (
                                  <p className="text-white/65 text-[9px] uppercase tracking-[0.15em] mt-2">
                                    Until {new Date(opt.availableUntil).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
                                  </p>
                                )}
                                {soldOut && <p className="text-[#c72d28] text-[9px] uppercase tracking-[0.2em] mt-2 font-medium">Sold Out</p>}
                              </div>
                            </div>
                            <p className="font-mono font-medium shrink-0" style={{ color: "#c9962a", fontSize: "20px" }}>
                              MUR {opt.price.toLocaleString()}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                ) : (
                <div>
                  {earlyBird ? (
                    <span className="text-[#c72d28] text-[9px] uppercase tracking-[0.25em] font-bold">Early Bird</span>
                  ) : (
                    <span className="text-white/65 text-[9px] uppercase tracking-[0.25em]">Just you</span>
                  )}
                  <p className="text-white leading-none mt-2 mb-3" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "clamp(28px,5vw,42px)" }}>
                    Solo Entry
                  </p>
                  <div className="flex items-baseline gap-3 mb-3">
                    <p className="font-mono font-medium" style={{ color: "#c9962a", fontSize: "28px" }}>
                      MUR {earlyBird ? earlyBirdPrice : regularPrice}
                    </p>
                    {earlyBird && (
                      <p className="text-white/65 text-[11px] line-through font-mono">MUR {regularPrice}</p>
                    )}
                  </div>
                  {earlyBird && (
                    <div className="space-y-1">
                      <p className="text-white/70 text-[10px] uppercase tracking-[0.2em]">Limited to 50 tickets</p>
                      {earlyBirdDeadlineLabel && (
                        <p className="text-white/65 text-[9px] uppercase tracking-[0.15em]">Price increases {earlyBirdDeadlineLabel}</p>
                      )}
                    </div>
                  )}
                </div>
                )}

                {/* Right: name, phone, button */}
                <div className="flex flex-col justify-center space-y-4">
                  <div>
                    <label htmlFor="ge-name" className={labelCls}>{groupSize > 1 ? "Guest 1 · You (booking) *" : "Your Name *"}</label>
                    <input
                      id="ge-name"
                      type="text"
                      value={geName}
                      onChange={(e) => setGeName(e.target.value)}
                      onFocus={() => setActiveGroupGuest(0)}
                      placeholder="Full name"
                      maxLength={groupSize > 1 ? 24 : undefined}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="ge-phone" className={labelCls}>
                      WhatsApp Number {selectedSolo && soloPassCount(selectedSolo) > 1 ? "*" : "(Optional)"}
                    </label>
                    <input
                      id="ge-phone"
                      type="tel"
                      value={gePhone}
                      onChange={(e) => setGePhone(e.target.value)}
                      placeholder="+230 5XXX XXXX"
                      className={inputCls}
                    />
                    {groupSize > 1 && (
                      <p className="text-white/60 text-[9px] mt-1.5 uppercase tracking-[0.15em]">All your group's passes are sent here</p>
                    )}
                  </div>
                  {Array.from({ length: groupSize - 1 }, (_, i) => (
                    <div key={i}>
                      <label htmlFor={`group-name-${i}`} className={labelCls}>Guest {i + 2} · Full Name *</label>
                      <input
                        id={`group-name-${i}`}
                        type="text"
                        value={groupNames[i] ?? ""}
                        onFocus={() => setActiveGroupGuest(i + 1)}
                        onChange={(e) => {
                          const value = e.target.value;
                          setGroupNames((prev) => {
                            const next = Array.from({ length: Math.max(prev.length, i + 1) }, (_, j) => prev[j] ?? "");
                            next[i] = value;
                            return next;
                          });
                        }}
                        placeholder="Full name"
                        maxLength={24}
                        className={inputCls}
                      />
                    </div>
                  ))}
                  {selectedSolo && (
                    <p className="text-white/75 text-[11px]">
                      Selected: <span className="text-white">{selectedSolo.label}</span>{" "}
                      <span className="font-mono text-[#c9962a]">· MUR {selectedSolo.price.toLocaleString()}</span>
                    </p>
                  )}
                  <button
                    onClick={handleGeneralEntryWA}
                    disabled={sendingGeneral || (soloOptions.length > 0 && !selectedSolo)}
                    className="flex items-center gap-2 bg-[#c72d28] hover:bg-[#a01f1f] disabled:opacity-40 text-white text-[9px] uppercase tracking-[0.2em] font-bold px-6 py-3.5 transition-colors self-start"
                  >
                    <SiWhatsapp className="w-3 h-3" />
                    {sendingGeneral ? "Sending..." : "Reserve via WhatsApp"}
                  </button>
                  <LegalNote action="reserving" />
                </div>
              </div>

              {/* Live pass preview for group tickets */}
              {selectedSolo && groupSize > 1 && (
                <div className="border-t border-white/10 mt-8 pt-8">
                  <p className="text-white/60 text-[9px] uppercase tracking-[0.25em] mb-5 text-center">
                    Guest {previewGuest + 1} Pass · Updates Live
                  </p>
                  <div style={{ display: "flex", justifyContent: "center", overflow: "hidden" }}>
                    <div style={{ flexShrink: 0, transformOrigin: "top center", transform: "scale(min(1, calc((100vw - 90px) / 323)))" }}>
                      <PassportCard
                        pass={{
                          name: groupGuestName(previewGuest),
                          tableLabel: accessTicketTypeFullLabel(selectedSolo),
                          photo: "",
                          id: `ACC-S-#00${previewGuest + 1}`,
                          date: eventDate,
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ── Step 1: Table selection ── */}
            <div className="mb-10">
              <div className="flex items-center gap-3 mb-4">
                <span className="w-6 h-px bg-[#c72d28]" />
                <span className="text-[#c72d28] text-[10px] uppercase tracking-[0.3em]">Table Reservations</span>
              </div>
              <p className="text-white leading-none mb-1" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "clamp(40px, 6vw, 72px)" }}>
                Reserve Your Table
              </p>
              <p className="text-xs uppercase tracking-[0.2em] mb-6 font-semibold" style={{ color: "rgba(201,150,42,0.85)" }}>{eventDate} · {eventVenue}</p>

              {tableTypes.length === 0 ? (
                <p className="text-white/65 text-sm">Table reservations for this night open soon — Solo Entry is available above.</p>
              ) : allTablesSoldOut ? (
                <div className="border border-[#c72d28]/30 bg-[#c72d28]/8 px-8 py-10 text-center max-w-lg">
                  <div className="font-black text-[#c72d28] mb-2" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "28px" }}>
                    TABLES FULLY BOOKED
                  </div>
                  <p className="text-white/70 text-sm">All tables are taken — Solo Entry above is still open.</p>
                </div>
              ) : (
                <>
                  {/* Area tabs */}
                  <div className="flex border border-white/15 w-full sm:w-fit mb-3" role="tablist" aria-label="Choose an area">
                    {areasWithTables.map((area) => {
                      const active = area === activeArea;
                      const left = ticketTypes.filter((t) => t.area === area).reduce((n, t) => n + t.available, 0);
                      return (
                        <button
                          key={area}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => selectArea(area)}
                          className={`flex-1 sm:flex-none px-4 sm:px-8 py-3 text-[10px] uppercase tracking-[0.2em] font-bold transition-colors border-r border-white/15 last:border-r-0 ${
                            active ? "bg-[#c9962a] text-black" : "text-white/75 hover:text-white"
                          } ${left <= 0 && !active ? "opacity-50" : ""}`}
                        >
                          {ACCESS_AREA_LABELS[area]}
                        </button>
                      );
                    })}
                  </div>
                  {activeArea && <p className="text-white/85 text-sm leading-relaxed mb-6">{AREA_BLURBS[activeArea]}</p>}

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {areaTypes.map((t) => {
                      const soldOut = t.available <= 0;
                      const isSelected = selectedTableId === t.id;
                      return (
                        <button
                          key={t.id}
                          onClick={() => !soldOut && selectTable(t)}
                          disabled={soldOut}
                          className={[
                            "text-left p-6 border transition-all duration-200",
                            soldOut
                              ? "opacity-40 pointer-events-none border-white/15"
                              : isSelected
                                ? "border-[#c9962a] bg-[#c9962a]/5"
                                : "border-white/15 hover:border-[#c9962a]/50",
                          ].join(" ")}
                        >
                          <span className="text-white leading-none block mb-3" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "28px" }}>
                            {t.label}
                          </span>
                          <p className="text-[#c9962a] text-base font-mono font-semibold mb-1">{priceLine(t)}</p>
                          <p className="text-sm font-mono text-white/80 mb-4">{totalLine(t)}</p>
                          {t.description && (
                            <p className="text-white/85 text-sm leading-relaxed mb-4 whitespace-pre-line">{t.description}</p>
                          )}
                          {soldOut ? (
                            <p className="text-[#c72d28] text-[11px] uppercase tracking-[0.2em] mb-3 font-bold">Sold Out</p>
                          ) : (
                            <p className={`text-[11px] uppercase tracking-[0.2em] mb-3 font-semibold ${t.available <= 2 ? "text-[#c72d28]" : "text-white/80"}`}>
                              {t.available <= 2 ? "Only " : ""}{t.available} {t.available === 1 ? "table" : "tables"} remaining
                            </p>
                          )}
                          <p className="text-[12px] text-white/80 font-medium">Entry tickets only · Drinks not included.</p>
                        </button>
                      );
                    })}
                  </div>

                  {!selectedConfig && (
                    <p className="text-center mt-6 text-white/80 text-sm">
                      Pick an area, then a table, to fill in your group details and receive your passes.
                    </p>
                  )}

                  {/* Let the customer pick exactly how many guests within the min/max range */}
                  {selectedConfig && selectedConfig.minGuests !== selectedConfig.maxGuests && (
                    <div className="mt-8 max-w-xs">
                      <label htmlFor="guest-count" className={labelCls}>
                        Number of Guests ({selectedConfig.minGuests}–{selectedConfig.maxGuests})
                      </label>
                      <input
                        id="guest-count"
                        type="number"
                        min={selectedConfig.minGuests}
                        max={selectedConfig.maxGuests}
                        value={guests.length}
                        onChange={(e) => {
                          const n = parseInt(e.target.value, 10);
                          if (!isNaN(n)) {
                            setGuestCount(Math.max(selectedConfig.minGuests, Math.min(selectedConfig.maxGuests, n)));
                          }
                        }}
                        className={inputCls}
                      />
                      <p className="text-[#c9962a] text-sm font-mono font-semibold mt-2">
                        Total: MUR {selectedTotal.toLocaleString()}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* ── Guest forms + passport preview ── */}
            {guests.length > 0 && selectedConfig && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
                {/* Guest forms */}
                <div className="lg:col-span-5 space-y-0">
                  {guests.map((guest, i) => (
                    <div
                      key={guest.passId}
                      onClick={() => setActiveGuest(i)}
                      className={[
                        "border-t border-white/10 pt-8 pb-8 pl-4 cursor-pointer transition-all",
                        activeGuest === i ? "border-l-2 border-l-[#c9962a]" : "border-l-2 border-l-transparent",
                      ].join(" ")}
                    >
                      <p className="text-[#c9962a] text-[10px] uppercase tracking-[0.3em] mb-6">{i === 0 ? "Guest 1 · You (booking)" : `Guest ${i + 1}`}</p>

                      <div className="mb-6">
                        <label htmlFor={`guest-name-${i}`} className={labelCls}>Full Name *</label>
                        <input
                          id={`guest-name-${i}`}
                          type="text"
                          value={guest.name}
                          onFocus={() => setActiveGuest(i)}
                          onChange={(e) => updateGuest(i, { name: e.target.value })}
                          placeholder="Full name"
                          maxLength={24}
                          className={inputCls}
                        />
                      </div>

                      <div className="mb-6">
                        <label className={labelCls}>Photo (Optional)</label>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); fileRefs.current[i]?.click(); }}
                          className="w-full border border-dashed border-white/10 hover:border-[#c9962a]/25 transition-colors cursor-pointer p-4 text-center"
                          aria-label={guest.photo ? `Photo ready for Guest ${i + 1} — tap to change` : `Upload photo for Guest ${i + 1}`}
                        >
                          <input
                            ref={(el) => { fileRefs.current[i] = el; }}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            tabIndex={-1}
                            aria-hidden="true"
                            onChange={(e) => { const f = e.target.files?.[0]; if (f) handlePhoto(i, f); }}
                          />
                          {guest.photo ? (
                            <div className="flex items-center gap-3">
                              <img src={guest.photo} alt="" className="w-9 h-11 object-cover object-top" />
                              <span className="text-white/70 text-[9px] uppercase tracking-[0.18em]">Photo ready · tap to change</span>
                            </div>
                          ) : (
                            <span className="text-white/60 text-[9px] uppercase tracking-[0.2em]">Upload photo</span>
                          )}
                        </button>
                      </div>

                      <div>
                        <label htmlFor={`guest-phone-${i}`} className={labelCls}>{i === 0 ? "Your WhatsApp Number *" : "WhatsApp Number (Optional)"}</label>
                        <input
                          id={`guest-phone-${i}`}
                          type="tel"
                          value={guest.phone}
                          onFocus={() => setActiveGuest(i)}
                          onChange={(e) => updateGuest(i, { phone: e.target.value })}
                          placeholder="+230 5XXX XXXX"
                          className={inputCls}
                        />
                        <p className="text-white/60 text-[9px] mt-1.5 uppercase tracking-[0.15em]">
                          {i === 0 ? "All your table's passes are sent here" : "Optional — for our records"}
                        </p>
                      </div>
                    </div>
                  ))}

                  {/* Summary + send */}
                  <div className="border-t border-white/10 pt-8 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-white text-base font-mono font-semibold">{accessTicketTypeFullLabel(selectedConfig)}</p>
                      <p className="text-[#c9962a] text-sm font-mono mt-0.5">{priceLine(selectedConfig)}</p>
                      <p className="text-white/80 text-sm font-mono font-semibold mt-1">MUR {selectedTotal.toLocaleString()} total</p>
                      <p className="text-white/80 text-[11px] uppercase tracking-[0.15em] mt-1">
                        {guests.length} {guests.length === 1 ? "pass" : "passes"}
                      </p>
                    </div>
                    <button
                      onClick={sendAllPasses}
                      disabled={sending}
                      className="flex items-center gap-2 bg-[#c9962a] hover:bg-[#b8860b] disabled:opacity-40 text-black text-[9px] uppercase tracking-[0.2em] font-bold px-6 py-4 transition-colors whitespace-nowrap"
                    >
                      <SiWhatsapp className="w-3 h-3" />
                      {sending ? "Confirming..." : "Confirm Table Reservation"}
                    </button>
                  </div>
                  <LegalNote action="confirming a reservation" className="mt-4" />
                </div>

                {/* Live passport preview */}
                <div className="lg:col-span-7 lg:sticky lg:top-8">
                  <p className="text-white/60 text-[9px] uppercase tracking-[0.25em] mb-5">
                    Guest {activeGuest + 1} Pass · Updates Live
                  </p>
                  <div style={{ display: "flex", justifyContent: "center", overflow: "hidden" }}>
                    <div style={{ flexShrink: 0, transformOrigin: "top center", transform: "scale(min(1, calc((100vw - 32px) / 323)))" }}>
                      <PassportCard
                        pass={{
                          name: guests[activeGuest]?.name ?? "",
                          tableLabel: accessTicketTypeFullLabel(selectedConfig),
                          photo: guests[activeGuest]?.photo ?? "",
                          id: guests[activeGuest]?.passId ?? "",
                          date: eventDate,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Past Editions gallery ── */}
      <div id="past-editions" className="border-t border-white/10 scroll-mt-24">
        <div className="px-5 sm:px-6 lg:px-12 pt-20 sm:pt-28 pb-12">
          <div className="flex items-center gap-4 mb-8">
            <span className="w-8 h-px bg-[#c72d28]" />
            <span className="text-[#c72d28] text-[10px] uppercase tracking-[0.3em]">Past Editions</span>
          </div>
          <h2 className="text-white leading-none mb-4" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif", fontSize: "clamp(48px, 7vw, 96px)" }}>
            THE NIGHTS SO FAR.
          </h2>
          <p style={{ fontSize: "13px", color: "rgba(255,255,255,0.75)" }} className="mb-8">A glimpse into what ACCESS looks like.</p>

          <CamGalleryLinks className="mb-8" />

          {pastAccessEvents.length > 0 && (
            <div className="mb-10 space-y-0 border border-white/10 max-w-xl">
              {pastAccessEvents.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10 last:border-0">
                  <span className="text-white text-sm">{ev.name}</span>
                  <span className="text-white/65 text-xs font-mono text-right">
                    {ev.date}{ev.venue ? ` · ${ev.venue}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Night tabs — All, then each edition that has photos/videos */}
          {galleryEditions.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {[{ id: "all", label: "All" }, ...galleryEditions].map((ed) => (
                <button
                  key={ed.id}
                  onClick={() => selectGalleryEdition(ed.id)}
                  className={`px-4 py-2 text-[10px] uppercase tracking-[0.2em] font-bold border transition-colors ${
                    galleryEdition === ed.id ? "border-[#c9962a] text-[#c9962a]" : "border-white/10 text-white/70 hover:text-white"
                  }`}
                >
                  {ed.label}
                </button>
              ))}
            </div>
          )}

          {/* Photos / Videos tab */}
          {galleryItems.length > 0 && (
            <div className="flex gap-0 border border-white/10 w-fit">
              {(["photos", "videos"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => selectGalleryTab(tab)}
                  className={`px-8 py-3 text-[10px] uppercase tracking-[0.25em] font-bold transition-colors border-r border-white/10 last:border-0 ${
                    galleryTab === tab ? "bg-[#c9962a] text-black" : "text-white/70 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
        </div>

        {galleryLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-5 h-5 text-white/65 animate-spin" />
          </div>
        ) : galleryItems.length === 0 ? (
          <div className="px-5 sm:px-6 lg:px-12 pb-16">
            <p className="text-white/60 text-sm">No photos or videos yet.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-0">
              {galleryDisplayed.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openGalleryLightbox(galleryFiltered.indexOf(item))}
                  aria-label={`View ${item.type === "video" ? "video" : "photo"}: ${item.alt || "ACCESS"}`}
                  className="relative overflow-hidden group h-64 sm:h-80 lg:h-96 text-left"
                >
                  {item.type === "video" ? (
                    <video
                      src={item.url}
                      preload="metadata"
                      muted
                      className="absolute inset-0 w-full h-full object-cover grayscale group-hover:grayscale-0 group-hover:scale-105 transition-all duration-700"
                    />
                  ) : (
                    <img
                      src={item.url}
                      alt={item.alt}
                      className="absolute inset-0 w-full h-full object-cover grayscale group-hover:grayscale-0 group-hover:scale-105 transition-all duration-700"
                      loading="lazy"
                    />
                  )}
                  {item.type === "video" && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-12 h-12 rounded-full bg-black/50 border border-white/30 flex items-center justify-center">
                        <Play className="w-5 h-5 text-white fill-white ml-0.5" />
                      </div>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-black/30 group-hover:bg-black/10 transition-colors duration-500" />
                </button>
              ))}
            </div>

            {galleryFiltered.length === 0 && (
              <div className="px-5 sm:px-6 lg:px-12 pb-16">
                <p className="text-white/60 text-sm">No {galleryTab} yet.</p>
              </div>
            )}

            {galleryHasMore && (
              <div className="flex flex-col items-center gap-3 py-12">
                <button
                  onClick={() => setGalleryVisibleCount((c) => c + GALLERY_PAGE_SIZE)}
                  className="border border-white/15 text-white/75 hover:text-white hover:border-[#c9962a]/50 text-[10px] uppercase tracking-[0.25em] font-bold px-8 py-3.5 transition-colors"
                >
                  Load More
                </button>
                <span className="text-white/60 text-[9px] uppercase tracking-[0.2em]">
                  {galleryDisplayed.length} of {galleryFiltered.length}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <AnimatePresence>
        {galleryLightboxIndex !== null && (
          <MediaLightbox
            items={galleryFiltered}
            index={galleryLightboxIndex}
            onClose={closeGalleryLightbox}
            onPrev={prevGalleryItem}
            onNext={nextGalleryItem}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

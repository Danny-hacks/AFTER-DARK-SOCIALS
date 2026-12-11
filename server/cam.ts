// ACCESS CAM — guests take photos in the browser; they show on the venue wall
// and in the event gallery.
//
// Every photo and video is kept twice: the guest's original (no frame, admin
// only) and a framed copy with a thumbnail that everyone else sees.
import type { Express, Request, Response, RequestHandler } from "express";
import { randomBytes } from "crypto";
import { readFile } from "fs/promises";
import path from "path";
import sharp from "sharp";
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db, pool } from "./db";
import { storage } from "./storage";
import { ObjectStorageService } from "./objectStorage";
import { processVideo, UnreadableVideo } from "./camVideo";
import { filterPhoto } from "./camFilter";
import { registerCamStatsRoutes } from "./camStats";
import { camMedia, camSettings, type CamMedia, type CamSettings } from "@shared/schema";
import { CAM_RATIOS, CAM_MAX_BYTES, CAM_MAX_VIDEO_BYTES, CAM_MAX_PER_DEVICE, type CamRatio } from "@shared/cam";

const objects = new ObjectStorageService();

// A whole venue can share one wifi address, so this is only a flood guard.
const MAX_PER_IP_PER_10_MIN = 400;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_ID = /^[A-Za-z0-9-]{8,64}$/;
const STATUSES = ["pending", "approved", "hidden"];

async function ensureTables() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cam_settings (
      event_id varchar PRIMARY KEY,
      slug text NOT NULL CONSTRAINT cam_settings_slug_unique UNIQUE,
      enabled boolean NOT NULL DEFAULT false,
      secret text NOT NULL,
      opens_at timestamptz,
      closes_at timestamptz,
      auto_approve_photos boolean NOT NULL DEFAULT true,
      frame_9x16_path text,
      frame_3x4_path text
    )`);
  await pool.query(
    `ALTER TABLE cam_settings ADD COLUMN IF NOT EXISTS auto_approve_videos boolean NOT NULL DEFAULT false`,
  );
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cam_media (
      id varchar PRIMARY KEY,
      event_id varchar NOT NULL,
      type text NOT NULL DEFAULT 'photo',
      original_path text NOT NULL,
      display_path text NOT NULL,
      thumb_path text NOT NULL,
      width integer NOT NULL,
      height integer NOT NULL,
      ratio text NOT NULL,
      display_name text,
      caption text,
      status text NOT NULL DEFAULT 'pending',
      device_id text NOT NULL,
      ip text,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  await pool.query(
    `CREATE INDEX IF NOT EXISTS cam_media_event_idx ON cam_media (event_id, status, created_at)`,
  );
}

const newSecret = () => randomBytes(9).toString("base64url");

function isOpen(s: CamSettings, now = Date.now()) {
  return (
    s.enabled &&
    (!s.opensAt || s.opensAt.getTime() <= now) &&
    (!s.closesAt || s.closesAt.getTime() > now)
  );
}

async function settingsBySlug(slug: string) {
  const [row] = await db.select().from(camSettings).where(eq(camSettings.slug, slug));
  return row;
}

async function getOrCreateSettings(eventId: string): Promise<CamSettings | undefined> {
  const [existing] = await db.select().from(camSettings).where(eq(camSettings.eventId, eventId));
  if (existing) return existing;
  const event = await storage.getAccessEvent(eventId);
  if (!event) return undefined;
  const base =
    `${event.name} ${event.date}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "access";
  let slug = base;
  for (let i = 2; await settingsBySlug(slug); i++) slug = `${base}-${i}`;
  await db.insert(camSettings).values({ eventId, slug, secret: newSecret() }).onConflictDoNothing();
  const [created] = await db.select().from(camSettings).where(eq(camSettings.eventId, eventId));
  return created;
}

async function frameFor(settings: CamSettings, ratio: CamRatio): Promise<Buffer> {
  const custom = ratio === "9x16" ? settings.frame9x16Path : settings.frame3x4Path;
  if (custom) {
    const [buf] = await (await objects.getObjectEntityFile(custom)).download();
    return buf;
  }
  return readFile(path.resolve(process.cwd(), "server", "assets", "cam", `frame-${ratio}.png`));
}

// Processing is memory-hungry; a busy dance floor shouldn't run twenty at once
// on a small server. Videos queue separately so they don't hold up photos.
function limiter(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async function <T>(job: () => Promise<T>): Promise<T> {
    if (running >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
const photoSlot = limiter(2);
const videoSlot = limiter(1);

// A phone that loses patience and asks again shouldn't process the same upload twice
const inProgress = new Map<string, Promise<void>>();

class BadUpload extends Error {}

async function processPhoto(input: Buffer, settings: CamSettings, ratio: CamRatio, filtered: boolean) {
  const meta = await sharp(input).metadata().catch(() => null);
  if (!meta || !["jpeg", "png", "webp"].includes(meta.format ?? "")) {
    throw new BadUpload("That file isn't a photo we can read");
  }
  // Re-encoding applies the phone's rotation and drops EXIF, GPS included.
  const original = await sharp(input)
    .rotate()
    .keepIccProfile()
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
    .toBuffer({ resolveWithObject: true });

  const { width, height } = CAM_RATIOS[ratio];
  const frame = await sharp(await frameFor(settings, ratio)).resize(width, height, { fit: "fill" }).png().toBuffer();
  // The film look goes on the shared copy only; the original stays as shot
  const cropped = await sharp(original.data).resize(width, height, { fit: "cover" }).png().toBuffer();
  const display = await sharp(filtered ? await filterPhoto(cropped) : cropped)
    .composite([{ input: frame }])
    .jpeg({ quality: 90 })
    .toBuffer();
  const thumb = await sharp(display).resize({ width: 400 }).jpeg({ quality: 78 }).toBuffer();
  return { original: original.data, width: original.info.width, height: original.info.height, display, thumb };
}

const publicItem = (m: CamMedia) => ({
  id: m.id,
  type: m.type,
  ratio: m.ratio,
  displayName: m.displayName,
  caption: m.caption,
  createdAt: m.createdAt,
});

async function removeFiles(m: CamMedia) {
  await Promise.all(
    [m.originalPath, m.displayPath, m.thumbPath].map((p) =>
      objects.privateFile(p).delete({ ignoreNotFound: true }),
    ),
  );
}

async function deleteMedia(ids: string[]) {
  const rows = await db.select().from(camMedia).where(inArray(camMedia.id, ids));
  // Row first, so it leaves the wall even if a file delete fails
  await db.delete(camMedia).where(inArray(camMedia.id, ids));
  for (const row of rows) await removeFiles(row).catch((e) => console.error("Cam file delete failed:", e));
}

export async function registerCamRoutes(app: Express, requireAuth: RequestHandler) {
  try {
    await ensureTables();
  } catch (e) {
    console.error("ACCESS CAM table setup failed:", e);
  }
  await registerCamStatsRoutes(app, requireAuth);

  const handle =
    (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
    async (req, res) => {
      try {
        await fn(req, res);
      } catch (error) {
        if (error instanceof BadUpload) return res.status(400).json({ error: error.message });
        console.error(`ACCESS CAM ${req.method} ${req.path}:`, error);
        if (!res.headersSent) res.status(500).json({ error: "Something went wrong — please try again" });
      }
    };

  // ─── Public ───────────────────────────────────────────────────────────────

  // Where the menu link goes: the upcoming edition's camera, else any that exists.
  // Never includes the key — that is only in the venue QR code.
  app.get("/api/cam-current", handle(async (_req, res) => {
    const all = await db.select().from(camSettings);
    const upcoming = await storage.getUpcomingAccessEvent();
    const current = all.find((s) => s.eventId === upcoming?.id) ?? all.find((s) => s.enabled) ?? all[0];
    res.json({ slug: current?.slug ?? null, open: current ? isOpen(current) : false });
  }));

  // Editions with something in their gallery, newest first
  app.get("/api/cam-galleries", handle(async (_req, res) => {
    const rows = await db
      .select({ eventId: camMedia.eventId, count: sql<number>`count(*)::int` })
      .from(camMedia)
      .where(eq(camMedia.status, "approved"))
      .groupBy(camMedia.eventId);
    const galleries = [];
    for (const row of rows) {
      const [settings] = await db.select().from(camSettings).where(eq(camSettings.eventId, row.eventId));
      const event = await storage.getAccessEvent(row.eventId);
      if (!settings || !event) continue;
      galleries.push({ slug: settings.slug, name: event.name, date: event.date, count: row.count });
    }
    galleries.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
    res.json({ galleries });
  }));

  // ?k= is checked here so the camera and wall know whether the link is good
  app.get("/api/cam/:slug", handle(async (req, res) => {
    const settings = await settingsBySlug(req.params.slug);
    if (!settings) return res.status(404).json({ error: "Not found" });
    const event = await storage.getAccessEvent(settings.eventId);
    res.json({
      name: event?.name ?? "ACCESS",
      date: event?.date ?? "",
      venue: event?.venue ?? "",
      open: isOpen(settings),
      validKey: req.query.k === settings.secret,
    });
  }));

  app.get("/api/cam/:slug/frame/:ratio", handle(async (req, res) => {
    const settings = await settingsBySlug(req.params.slug);
    const ratio = req.params.ratio as CamRatio;
    if (!settings || !CAM_RATIOS[ratio]) return res.sendStatus(404);
    res.set({ "Content-Type": "image/png", "Cache-Control": "public, max-age=300" });
    res.send(await frameFor(settings, ratio));
  }));

  app.get("/api/cam/:slug/media", handle(async (req, res) => {
    const settings = await settingsBySlug(req.params.slug);
    if (!settings) return res.status(404).json({ error: "Not found" });
    // The wall and gallery shuffle and filter, so they ask for everything at once
    const limit = req.query.all ? 1000 : Math.min(100, Math.max(1, parseInt(String(req.query.limit), 10) || 30));
    const cursor = req.query.cursor ? new Date(String(req.query.cursor)) : null;
    const approved = and(eq(camMedia.eventId, settings.eventId), eq(camMedia.status, "approved"));
    const rows = await db
      .select()
      .from(camMedia)
      .where(cursor && !isNaN(cursor.getTime()) ? and(approved, lt(camMedia.createdAt, cursor)) : approved)
      .orderBy(desc(camMedia.createdAt))
      .limit(limit + 1);
    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(camMedia).where(approved);
    const page = rows.slice(0, limit);
    res.json({
      items: page.map(publicItem),
      nextCursor: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
      total,
    });
  }));

  // Which gallery shots this phone posted. The phone's random id is never in any
  // public list, so only that phone can claim them.
  app.get("/api/cam/:slug/mine", handle(async (req, res) => {
    const settings = await settingsBySlug(req.params.slug);
    if (!settings) return res.status(404).json({ error: "Not found" });
    const deviceId = String(req.headers["x-cam-device"] ?? "");
    const rows = DEVICE_ID.test(deviceId)
      ? await db
          .select({ id: camMedia.id })
          .from(camMedia)
          .where(and(eq(camMedia.eventId, settings.eventId), eq(camMedia.deviceId, deviceId)))
      : [];
    res.set("Cache-Control", "no-store").json({ ids: rows.map((r) => r.id) });
  }));

  // Framed photos and videos. Anything not approved is only visible to admins.
  // Everyone can view; downloading is for whoever posted it, and admins.
  app.get("/api/cam/media/:id/:variant", handle(async (req, res) => {
    const { id, variant } = req.params;
    if (variant !== "display" && variant !== "thumb") return res.sendStatus(404);
    const [row] = await db.select().from(camMedia).where(eq(camMedia.id, id));
    if (!row || (row.status !== "approved" && !req.session?.isAdmin)) return res.sendStatus(404);
    const filePath = variant === "thumb" ? row.thumbPath : row.displayPath;
    if (req.query.download) {
      if (!req.session?.isAdmin && req.query.device !== row.deviceId) {
        return res.status(403).json({ error: "Only the person who posted this can download it" });
      }
      res.attachment(`access-cam-${row.id.slice(0, 8)}${path.extname(filePath)}`);
    }
    await objects.downloadObject(
      objects.privateFile(filePath),
      res,
      row.status === "approved" && !req.query.download ? 3600 : 0,
      req.headers.range, // iPhones only play video served in ranges
    );
  }));

  // ─── Guest upload ─────────────────────────────────────────────────────────
  // The phone uploads straight to storage (the host rejects large requests),
  // then asks us to process it.

  async function checkGuest(req: Request, res: Response) {
    const settings = await settingsBySlug(req.params.slug);
    const { k, deviceId, uploadId } = req.body ?? {};
    if (!settings || k !== settings.secret || !isOpen(settings)) {
      res.status(403).json({ error: "ACCESS CAM is closed", closed: true });
      return null;
    }
    if (!DEVICE_ID.test(String(deviceId)) || !UUID.test(String(uploadId))) {
      res.status(400).json({ error: "Bad request" });
      return null;
    }
    // A retry of something already saved just succeeds
    const [saved] = await db.select().from(camMedia).where(eq(camMedia.id, uploadId));
    if (saved) {
      res.json({ done: true, status: saved.status });
      return null;
    }
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
    const [{ mine }] = await db
      .select({ mine: sql<number>`count(*)::int` })
      .from(camMedia)
      .where(and(eq(camMedia.eventId, settings.eventId), eq(camMedia.deviceId, deviceId)));
    if (mine >= CAM_MAX_PER_DEVICE) {
      res.status(429).json({ error: `You've reached the ${CAM_MAX_PER_DEVICE} post limit — thank you!`, limit: true });
      return null;
    }
    const [{ fromIp }] = await db
      .select({ fromIp: sql<number>`count(*)::int` })
      .from(camMedia)
      .where(and(eq(camMedia.ip, ip), gt(camMedia.createdAt, new Date(Date.now() - 10 * 60 * 1000))));
    if (fromIp >= MAX_PER_IP_PER_10_MIN) {
      res.status(429).json({ error: "Lots of uploads right now — try again in a few minutes" });
      return null;
    }
    return { settings, deviceId: String(deviceId), uploadId: String(uploadId), ip };
  }

  app.post("/api/cam/:slug/upload-url", handle(async (req, res) => {
    const guest = await checkGuest(req, res);
    if (!guest) return;
    res.json({ uploadURL: await objects.getPrivateUploadURL(`cam-incoming/${guest.uploadId}`) });
  }));

  app.post("/api/cam/:slug/complete", handle(async (req, res) => {
    const guest = await checkGuest(req, res);
    if (!guest) return;
    const { settings, uploadId } = guest;
    const ratio: CamRatio = req.body.ratio === "3x4" ? "3x4" : "9x16";
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);

    const video = req.body.kind === "video";
    const filtered = req.body.filter !== false; // on unless the guest turned it off
    const incoming = objects.privateFile(`cam-incoming/${uploadId}`);
    const status = (video ? settings.autoApproveVideos : settings.autoApprovePhotos) ? "approved" : "pending";
    const { deviceId, ip } = guest;

    async function save() {
      const [exists] = await incoming.exists();
      if (!exists) throw new BadUpload("The upload didn't arrive — please try again");
      const [meta] = await incoming.getMetadata();
      if (Number(meta.size) > (video ? CAM_MAX_VIDEO_BYTES : CAM_MAX_BYTES)) {
        await incoming.delete({ ignoreNotFound: true });
        throw new BadUpload(video ? "That video is too large (100 MB max)" : "That photo is too large (15 MB max)");
      }

      const store = (p: string, data: Buffer, contentType: string) =>
        objects.privateFile(p).save(data, { contentType, resumable: false });
      const base = `${settings.eventId}/${uploadId}`;
      const thumbPath = `cam/${base}-thumb.jpg`;
      let files: { originalPath: string; displayPath: string; width: number; height: number };

      if (video) {
        files = await videoSlot(async () => {
          const out = await processVideo({
            download: (destination) => incoming.download({ destination }),
            contentType: String(meta.contentType ?? ""),
            frame: await frameFor(settings, ratio),
            ratio,
            mirrored: req.body.mirrored === true,
            filtered,
          }).catch((e) => {
            throw e instanceof UnreadableVideo ? new BadUpload(e.message) : e;
          });
          const originalPath = `cam-originals/${base}.${out.originalExt}`;
          const displayPath = `cam/${base}.mp4`;
          await Promise.all([
            store(originalPath, out.original, out.originalType),
            store(displayPath, out.display, "video/mp4"),
            store(thumbPath, out.thumb, "image/jpeg"),
          ]);
          return { originalPath, displayPath, width: out.width, height: out.height };
        });
      } else {
        files = await photoSlot(async () => {
          const [input] = await incoming.download();
          const photo = await processPhoto(input, settings, ratio, filtered);
          const originalPath = `cam-originals/${base}.jpg`;
          const displayPath = `cam/${base}.jpg`;
          await Promise.all([
            store(originalPath, photo.original, "image/jpeg"),
            store(displayPath, photo.display, "image/jpeg"),
            store(thumbPath, photo.thumb, "image/jpeg"),
          ]);
          return { originalPath, displayPath, width: photo.width, height: photo.height };
        });
      }

      await db
        .insert(camMedia)
        .values({
          id: uploadId,
          eventId: settings.eventId,
          type: video ? "video" : "photo",
          ...files,
          thumbPath,
          ratio,
          displayName: text(req.body.displayName, 30),
          caption: text(req.body.caption, 60),
          status,
          deviceId,
          ip,
          createdAt: new Date(),
        })
        .onConflictDoNothing();
      await incoming.delete({ ignoreNotFound: true }).catch(() => {});
    }

    let job = inProgress.get(uploadId);
    if (!job) {
      job = save().finally(() => inProgress.delete(uploadId));
      inProgress.set(uploadId, job);
    }
    await job;
    res.json({ done: true, status });
  }));

  // ─── Admin ────────────────────────────────────────────────────────────────

  // Which edition the sidebar link opens: the upcoming one, else the latest
  app.get("/api/admin/cam/current", requireAuth, handle(async (_req, res) => {
    const event = (await storage.getUpcomingAccessEvent()) ?? (await storage.getAllAccessEvents())[0];
    res.json({ eventId: event?.id ?? null });
  }));

  app.get("/api/admin/cam/media/:id/original", requireAuth, handle(async (req, res) => {
    const [row] = await db.select().from(camMedia).where(eq(camMedia.id, req.params.id));
    if (!row) return res.sendStatus(404);
    res.attachment(`access-cam-${row.id.slice(0, 8)}-original${path.extname(row.originalPath)}`);
    await objects.downloadObject(objects.privateFile(row.originalPath), res, 0);
  }));

  app.post("/api/admin/cam/media/bulk", requireAuth, handle(async (req, res) => {
    const { ids, action } = req.body ?? {};
    if (!Array.isArray(ids) || ids.length === 0) return res.status(400).json({ error: "Nothing selected" });
    if (action === "delete") await deleteMedia(ids.map(String));
    else if (action === "approved" || action === "hidden") {
      await db.update(camMedia).set({ status: action }).where(inArray(camMedia.id, ids.map(String)));
    } else return res.status(400).json({ error: "Unknown action" });
    res.json({ success: true });
  }));

  app.patch("/api/admin/cam/media/:id", requireAuth, handle(async (req, res) => {
    const { status } = req.body ?? {};
    if (!STATUSES.includes(status)) return res.status(400).json({ error: "Unknown status" });
    await db.update(camMedia).set({ status }).where(eq(camMedia.id, req.params.id));
    res.json({ success: true });
  }));

  app.delete("/api/admin/cam/media/:id", requireAuth, handle(async (req, res) => {
    await deleteMedia([req.params.id]);
    res.json({ success: true });
  }));

  app.get("/api/admin/cam/:eventId", requireAuth, handle(async (req, res) => {
    const settings = await getOrCreateSettings(req.params.eventId);
    if (!settings) return res.status(404).json({ error: "Edition not found" });
    const event = await storage.getAccessEvent(settings.eventId);
    res.json({ settings, open: isOpen(settings), event });
  }));

  app.patch("/api/admin/cam/:eventId", requireAuth, handle(async (req, res) => {
    const current = await getOrCreateSettings(req.params.eventId);
    if (!current) return res.status(404).json({ error: "Edition not found" });
    const body = req.body ?? {};
    const changes: Partial<CamSettings> = {};
    if (typeof body.enabled === "boolean") changes.enabled = body.enabled;
    if (typeof body.autoApprovePhotos === "boolean") changes.autoApprovePhotos = body.autoApprovePhotos;
    if (typeof body.autoApproveVideos === "boolean") changes.autoApproveVideos = body.autoApproveVideos;
    for (const key of ["opensAt", "closesAt"] as const) {
      if (body[key] === undefined) continue;
      const date = body[key] ? new Date(body[key]) : null;
      if (date && isNaN(date.getTime())) return res.status(400).json({ error: "Invalid date" });
      changes[key] = date;
    }
    for (const key of ["frame9x16Path", "frame3x4Path"] as const) {
      if (body[key] === undefined) continue;
      if (body[key] && !String(body[key]).startsWith("/objects/uploads/")) {
        return res.status(400).json({ error: "Invalid frame" });
      }
      changes[key] = body[key] || null;
    }
    if (body.regenerateSecret) changes.secret = newSecret();
    if (Object.keys(changes).length) {
      await db.update(camSettings).set(changes).where(eq(camSettings.eventId, current.eventId));
    }
    res.json({ success: true });
  }));

  app.get("/api/admin/cam/:eventId/media", requireAuth, handle(async (req, res) => {
    const rows = await db
      .select()
      .from(camMedia)
      .where(eq(camMedia.eventId, req.params.eventId))
      .orderBy(desc(camMedia.createdAt));
    res.json({ items: rows.map((m) => ({ ...publicItem(m), status: m.status, width: m.width, height: m.height })) });
  }));
}

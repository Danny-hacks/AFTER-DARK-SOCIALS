// ACCESS CAM stats: how many phones opened the camera and gallery, and how often
// each shot was viewed, saved or shared. One row per phone per thing, counted up.
import type { Express, RequestHandler } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, pool } from "./db";
import { camMedia, camSettings, camStats } from "@shared/schema";
import { CAM_STAT_KINDS, type CamStatCount, type CamStatKind, type CamStats } from "@shared/cam";

const DEVICE_ID = /^[A-Za-z0-9-]{8,64}$/;
const ABOUT_MEDIA: CamStatKind[] = ["view", "save", "share"];

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cam_stats (
      event_id varchar NOT NULL,
      device_id text NOT NULL,
      kind text NOT NULL,
      media_id varchar NOT NULL DEFAULT '',
      times integer NOT NULL DEFAULT 1,
      first_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT cam_stats_pk PRIMARY KEY (event_id, device_id, kind, media_id)
    )`);
}

export async function registerCamStatsRoutes(app: Express, requireAuth: RequestHandler) {
  try {
    await ensureTable();
  } catch (e) {
    console.error("ACCESS CAM stats table setup failed:", e);
  }

  // Counting must never get in a guest's way, so this always answers quietly
  app.post("/api/cam/:slug/track", async (req, res) => {
    try {
      const { kind, deviceId, mediaId } = req.body ?? {};
      if (!CAM_STAT_KINDS.includes(kind) || !DEVICE_ID.test(String(deviceId))) return res.sendStatus(204);
      const [settings] = await db.select().from(camSettings).where(eq(camSettings.slug, req.params.slug));
      if (!settings) return res.sendStatus(204);

      let about = "";
      if (ABOUT_MEDIA.includes(kind)) {
        const [media] = await db
          .select({ id: camMedia.id })
          .from(camMedia)
          .where(and(eq(camMedia.id, String(mediaId)), eq(camMedia.eventId, settings.eventId)));
        if (!media) return res.sendStatus(204);
        about = media.id;
      }

      await db
        .insert(camStats)
        .values({ eventId: settings.eventId, deviceId, kind, mediaId: about })
        .onConflictDoUpdate({
          target: [camStats.eventId, camStats.deviceId, camStats.kind, camStats.mediaId],
          set: { times: sql`${camStats.times} + 1` },
        });
    } catch (e) {
      console.error("ACCESS CAM stats:", e);
    }
    res.sendStatus(204);
  });

  app.get("/api/admin/cam/:eventId/stats", requireAuth, async (req, res) => {
    try {
      const { eventId } = req.params;
      const rows = await db.select().from(camStats).where(eq(camStats.eventId, eventId));
      const posts = await db
        .select({ id: camMedia.id, deviceId: camMedia.deviceId })
        .from(camMedia)
        .where(eq(camMedia.eventId, eventId));
      const existing = new Set(posts.map((p) => p.id));

      const total = (kind: CamStatKind): CamStatCount => {
        // Counts for deleted posts are left out
        const matching = rows.filter((r) => r.kind === kind && (!r.mediaId || existing.has(r.mediaId)));
        return {
          times: matching.reduce((n, r) => n + r.times, 0),
          phones: new Set(matching.map((r) => r.deviceId)).size,
        };
      };

      const media: CamStats["media"] = {};
      for (const row of rows) {
        if (!existing.has(row.mediaId)) continue;
        const counts = (media[row.mediaId] ??= { view: 0, save: 0, share: 0 });
        counts[row.kind as "view" | "save" | "share"] += row.times;
      }

      const stats: CamStats = {
        camera: total("camera"),
        gallery: total("gallery"),
        view: total("view"),
        save: total("save"),
        share: total("share"),
        posts: posts.length,
        posters: new Set(posts.map((p) => p.deviceId)).size,
        media,
      };
      res.set("Cache-Control", "no-store").json(stats);
    } catch (e) {
      console.error("ACCESS CAM stats:", e);
      res.status(500).json({ error: "Couldn't load the stats" });
    }
  });
}

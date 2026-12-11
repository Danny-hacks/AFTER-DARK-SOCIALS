import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, boolean, integer, json, index, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

// Managed entirely at runtime by connect-pg-simple (server/routes.ts's
// session middleware), not by application code — declared here only so
// `drizzle-kit push` recognizes it and stops prompting to drop it as an
// "unknown" table on every push. Columns/shape must match what
// connect-pg-simple itself creates; never insert/query through this
// directly.
export const sessions = pgTable("sessions", {
  sid: varchar("sid").primaryKey(),
  sess: json("sess").notNull(),
  expire: timestamp("expire", { precision: 6 }).notNull(),
}, (table) => ({
  expireIdx: index("IDX_session_expire").on(table.expire),
}));

export const ticketPurchases = pgTable("ticket_purchases", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventId: varchar("event_id"),
  customerName: text("customer_name").notNull(),
  customerEmail: text("customer_email"),
  customerPhone: text("customer_phone").notNull(),
  ticketType: text("ticket_type").notNull().default("Early Bird"),
  price: text("price").notNull().default("Rs 350"),
  quantity: integer("quantity").notNull().default(1),
  // JSON-encoded string[] of the OTHER ticket holders' names when quantity > 1
  // (the purchaser's own name/customerName covers the first ticket) — same
  // convention as accessReservations.guestsJson.
  guestNamesJson: text("guest_names_json"),
  paymentMethod: text("payment_method").notNull(),
  deliveryMethod: text("delivery_method").notNull().default("email"),
  paymentProofUrl: text("payment_proof_url"),
  status: text("status").notNull().default("pending"),
  ticketId: varchar("ticket_id"),
  createdAt: timestamp("created_at").defaultNow(),
  verifiedAt: timestamp("verified_at"),
  rejectedAt: timestamp("rejected_at"),
  rejectionReason: text("rejection_reason"),
});

export const tickets = pgTable("tickets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventId: varchar("event_id"),
  purchaseId: varchar("purchase_id"),
  referenceCode: text("reference_code").notNull().unique(),
  customerName: text("customer_name").notNull(),
  customerEmail: text("customer_email"),
  customerPhone: text("customer_phone"),
  ticketType: text("ticket_type").notNull().default("Phase 1"),
  price: text("price").notNull().default("Rs 350"),
  paymentMethod: text("payment_method"),
  deliveryMethod: text("delivery_method").default("email"),
  qrCode: text("qr_code").notNull(),
  isUsed: boolean("is_used").notNull().default(false),
  isDelivered: boolean("is_delivered").notNull().default(false),
  deliveredAt: timestamp("delivered_at"),
  createdAt: timestamp("created_at").defaultNow(),
  usedAt: timestamp("used_at"),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export const insertTicketPurchaseSchema = createInsertSchema(ticketPurchases).omit({
  id: true,
  ticketId: true,
  status: true,
  createdAt: true,
  verifiedAt: true,
  rejectedAt: true,
  rejectionReason: true,
});

export const insertTicketSchema = createInsertSchema(tickets).pick({
  eventId: true,
  purchaseId: true,
  referenceCode: true,
  customerName: true,
  customerEmail: true,
  customerPhone: true,
  ticketType: true,
  price: true,
  paymentMethod: true,
  deliveryMethod: true,
});

export const events = pgTable("events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  slug: text("slug").unique(),
  name: text("name").notNull(),
  date: text("date").notNull(),
  time: text("time"),
  venue: text("venue"),
  description: text("description"),
  subtitle: text("subtitle"),
  artists: text("artists"), // JSON-encoded string[]
  volume: text("volume"), // matches gallery_photos.volume, links a past event to its photo set
  collaborators: text("collaborators"), // free text, e.g. "Kultur'M, Brand X" — shown as "In collaboration with ..."
  bannersJson: text("banners_json"), // JSON-encoded string[] of image URLs for the event page's banner slider
  videoUrl: text("video_url"),
  imageUrl: text("image_url"),
  isPast: boolean("is_past").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEventSchema = createInsertSchema(events).omit({
  id: true,
  createdAt: true,
});

export const heroSlides = pgTable("hero_slides", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  type: text("type").notNull(), // "image" or "video"
  url: text("url").notNull(),
  title: text("title"),
  order: text("order").notNull().default("0"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertHeroSlideSchema = createInsertSchema(heroSlides).omit({
  id: true,
  createdAt: true,
});

export const accessReservations = pgTable("access_reservations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tableType: text("table_type").notNull(),
  tableLabel: text("table_label").notNull(),
  guestsJson: text("guests_json").notNull(),
  status: text("status").notNull().default("pending_payment"),
  source: text("source").notNull().default("public"),
  // Which ACCESS edition this reservation was made for — null on rows
  // created before this column existed. Capacity counts are scoped to a
  // specific eventId so a new edition doesn't inherit a previous one's
  // "sold out" state.
  eventId: varchar("event_id"),
  // The access_ticket_types row this booking is for (null for Solo Entry
  // and for reservations made before ticket types existed).
  ticketTypeId: varchar("ticket_type_id"),
  createdAt: timestamp("created_at").defaultNow(),
  approvedAt: timestamp("approved_at"),
});

export const insertAccessReservationSchema = createInsertSchema(accessReservations).omit({
  id: true,
  createdAt: true,
  approvedAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type InsertTicketPurchase = z.infer<typeof insertTicketPurchaseSchema>;
export type TicketPurchase = typeof ticketPurchases.$inferSelect;
export type InsertTicket = z.infer<typeof insertTicketSchema>;
export type Ticket = typeof tickets.$inferSelect;
export type InsertEvent = z.infer<typeof insertEventSchema>;
export type Event = typeof events.$inferSelect;
export type InsertHeroSlide = z.infer<typeof insertHeroSlideSchema>;
export type HeroSlide = typeof heroSlides.$inferSelect;
export type InsertAccessReservation = z.infer<typeof insertAccessReservationSchema>;
export type AccessReservation = typeof accessReservations.$inferSelect;

export const galleryPhotos = pgTable("gallery_photos", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  url: text("url").notNull(),
  alt: text("alt").notNull().default(""),
  // Required for "aftr" items (an edition, e.g. "VOL. 3"); unused/empty for
  // "access" items, which aren't split by edition.
  volume: text("volume").notNull().default(""),
  eventId: varchar("event_id"),
  order: integer("order").notNull().default(0),
  // "image" | "video"
  type: text("type").notNull().default("image"),
  // "aftr" | "access" — which public gallery this item belongs to. Both
  // share this one table/set of admin+public routes, filtered client-side.
  section: text("section").notNull().default("aftr"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertGalleryPhotoSchema = createInsertSchema(galleryPhotos).omit({
  id: true,
  createdAt: true,
});

export type InsertGalleryPhoto = z.infer<typeof insertGalleryPhotoSchema>;
export type GalleryPhoto = typeof galleryPhotos.$inferSelect;

export const accessTableInventory = pgTable("access_table_inventory", {
  tableType: varchar("table_type").primaryKey(),
  label: text("label").notNull(),
  price: integer("price").notNull(),
  pricePerPerson: integer("price_per_person").notNull(),
  capacity: integer("capacity").notNull(),
  maxGuests: integer("max_guests").notNull(),
  minGuests: integer("min_guests").notNull(),
  // Admin override for "tables used" shown publicly — when set, this
  // replaces the real confirmed-reservation count entirely (e.g. to hold a
  // table booked outside the system, or free one up without touching real
  // reservation rows). Null means use the real count as before.
  manualUsed: integer("manual_used"),
});

export const insertAccessTableInventorySchema = createInsertSchema(accessTableInventory);

export type InsertAccessTableInventory = z.infer<typeof insertAccessTableInventorySchema>;
export type AccessTableInventory = typeof accessTableInventory.$inferSelect;

export const eventTicketTiers = pgTable("event_ticket_tiers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventId: varchar("event_id").notNull(),
  name: text("name").notNull(),
  price: integer("price").notNull(),
  order: integer("order").notNull().default(0),
  // When this tier stops being offered (e.g. Early Bird closes at midnight
  // before the event). Null means it never expires on its own — typically
  // the last/standard tier, used as the catch-all once earlier ones close.
  deadline: timestamp("deadline"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertEventTicketTierSchema = createInsertSchema(eventTicketTiers, {
  // Sent over JSON as an ISO string (or omitted/null) — coerce rather than
  // requiring an actual Date instance, which JSON can't carry.
  deadline: z.coerce.date().nullable().optional(),
}).omit({
  id: true,
  createdAt: true,
});

export type InsertEventTicketTier = z.infer<typeof insertEventTicketTierSchema>;
export type EventTicketTier = typeof eventTicketTiers.$inferSelect;

export const accessEvents = pgTable("access_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull().default("ACCESS"),
  date: text("date").notNull(),
  time: text("time"),
  venue: text("venue"),
  description: text("description"),
  posterUrl: text("poster_url"),
  bannerUrl: text("banner_url"),
  // JSON-encoded {name, origin, genres}[] — same convention as
  // ticketPurchases.guestNamesJson. Null/empty means no lineup configured.
  lineupJson: text("lineup_json"),
  // General-entry early-bird pricing window for this specific edition —
  // null deadline means early-bird pricing is simply off.
  earlyBirdDeadline: timestamp("early_bird_deadline"),
  earlyBirdPrice: integer("early_bird_price"),
  regularPrice: integer("regular_price"),
  // free text, e.g. "Kultur'M, Brand X" — shown as "In collaboration with ..."
  collaborators: text("collaborators"),
  // Important note shown prominently on the booking section, e.g. a dress
  // code like "Masks are mandatory". Null = none.
  entryNote: text("entry_note"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAccessEventSchema = createInsertSchema(accessEvents, {
  // Sent over JSON as an ISO string (or omitted/null) — coerce rather than
  // requiring an actual Date instance, which JSON can't carry.
  earlyBirdDeadline: z.coerce.date().nullable().optional(),
}).omit({
  id: true,
  createdAt: true,
});

export type InsertAccessEvent = z.infer<typeof insertAccessEventSchema>;
export type AccessEvent = typeof accessEvents.$inferSelect;

// Bookable options for one ACCESS edition, set up by admin per edition:
// tables (e.g. "VIP Lounge — Table for 4") in one of ACCESS_AREAS, and
// Solo Entry options (area "solo", one person each). When an edition has no
// solo options, Solo Entry falls back to the edition's earlyBird/regular price.
export const ACCESS_AREAS = ["vip_lounge", "terrace", "bar_area"] as const;
export type AccessArea = (typeof ACCESS_AREAS)[number];
export const ACCESS_AREA_LABELS: Record<AccessArea, string> = {
  vip_lounge: "VIP Lounge",
  terrace: "Terrace",
  bar_area: "Bar Area",
};

export const ACCESS_SOLO_AREA = "solo";

export const accessTicketTypes = pgTable("access_ticket_types", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventId: varchar("event_id").notNull(),
  area: text("area").notNull(), // one of ACCESS_AREAS, or ACCESS_SOLO_AREA
  label: text("label").notNull(), // e.g. "Table for 4", "Section (8–12 guests)"
  minGuests: integer("min_guests").notNull().default(1),
  maxGuests: integer("max_guests").notNull().default(1),
  // "flat" = price is for the whole table (books out to maxGuests);
  // "per_person" = price per guest, customer picks minGuests..maxGuests.
  pricingMode: text("pricing_mode").notNull().default("flat"),
  price: integer("price").notNull(),
  capacity: integer("capacity").notNull().default(1), // how many of these tables exist
  // Admin override for "tables used" — replaces the real confirmed count.
  manualUsed: integer("manual_used"),
  order: integer("order").notNull().default(0),
  // Shown under the option on the booking page. Null = none.
  description: text("description"),
  // Option disappears from the booking page after this (e.g. early bird).
  // Null = available until the night.
  availableUntil: timestamp("available_until"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertAccessTicketTypeSchema = createInsertSchema(accessTicketTypes, {
  availableUntil: z.coerce.date().nullable().optional(),
}).omit({
  id: true,
  createdAt: true,
});

export type InsertAccessTicketType = z.infer<typeof insertAccessTicketTypeSchema>;
export type AccessTicketType = typeof accessTicketTypes.$inferSelect;

// ─── ACCESS CAM ─────────────────────────────────────────────────────────────
// One row per ACCESS edition that has the guest camera set up. These two
// tables are also created at server startup (server/cam.ts) — keep in step.
export const camSettings = pgTable("cam_settings", {
  eventId: varchar("event_id").primaryKey(), // access_events.id
  slug: text("slug").notNull().unique(),
  enabled: boolean("enabled").notNull().default(false),
  secret: text("secret").notNull(),
  opensAt: timestamp("opens_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  autoApprovePhotos: boolean("auto_approve_photos").notNull().default(true),
  autoApproveVideos: boolean("auto_approve_videos").notNull().default(false),
  // Replacement frames (object paths); null = the built-in frames
  frame9x16Path: text("frame_9x16_path"),
  frame3x4Path: text("frame_3x4_path"),
});

export const camMedia = pgTable("cam_media", {
  id: varchar("id").primaryKey(),
  eventId: varchar("event_id").notNull(),
  type: text("type").notNull().default("photo"),
  originalPath: text("original_path").notNull(), // no frame — admin only
  displayPath: text("display_path").notNull(), // framed
  thumbPath: text("thumb_path").notNull(), // framed, small
  width: integer("width").notNull(), // of the original
  height: integer("height").notNull(),
  ratio: text("ratio").notNull(), // "9x16" | "3x4"
  displayName: text("display_name"),
  caption: text("caption"),
  status: text("status").notNull().default("pending"), // pending | approved | hidden
  deviceId: text("device_id").notNull(),
  ip: text("ip"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("cam_media_event_idx").on(t.eventId, t.status, t.createdAt)]);

// One row per phone per thing it did, counted up (also created in server/camStats.ts)
export const camStats = pgTable("cam_stats", {
  eventId: varchar("event_id").notNull(),
  deviceId: text("device_id").notNull(),
  kind: text("kind").notNull(), // camera | gallery | view | save | share
  mediaId: varchar("media_id").notNull().default(""),
  times: integer("times").notNull().default(1),
  firstAt: timestamp("first_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ name: "cam_stats_pk", columns: [t.eventId, t.deviceId, t.kind, t.mediaId] })]);

export type CamSettings = typeof camSettings.$inferSelect;
export type CamMedia = typeof camMedia.$inferSelect;

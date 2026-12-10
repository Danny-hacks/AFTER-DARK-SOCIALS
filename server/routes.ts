import type { Express, Request, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { registerCamRoutes } from "./cam";
import {
  insertTicketSchema,
  insertEventSchema,
  insertHeroSlideSchema,
  insertTicketPurchaseSchema,
  insertGalleryPhotoSchema,
  insertEventTicketTierSchema,
  insertAccessEventSchema,
  insertAccessTicketTypeSchema,
  ACCESS_AREAS,
  ACCESS_SOLO_AREA,
} from "@shared/schema";
import session from "express-session";
import connectPg from "connect-pg-simple";
import nodemailer from "nodemailer";
import { appendTicketToSheet, initializeSheetHeaders } from "./googleSheets";
import { pool } from "./db";
import { ticketRefPrefix, generateTicketRef } from "./ticketRef";
import { accessPassPrefix, accessTicketTypeFullLabel, isOnSale, isSoloType, soloPassCount, withAvailability } from "@shared/accessTickets";

// Simple admin credentials - in production, use proper authentication
const ADMIN_USERNAME = "aftr_admin";

// Extend session data type
declare module "express-session" {
  interface SessionData {
    isAdmin?: boolean;
  }
}

// Middleware to check admin authentication
function requireAuth(req: Request, res: Response, next: any) {
  if (!req.session?.isAdmin) {
    return res.status(401).json({ error: "Authentication required" });
  }
  next();
}

export async function registerRoutes(app: Express): Promise<Server> {
  // One-time startup correction: fix Golden VIP tickets that were incorrectly priced
  try {
    await pool.query(`
      UPDATE tickets SET price = 'Rs 700' WHERE ticket_type = 'Golden VIP' AND price = 'Rs 350';
      UPDATE ticket_purchases SET price = 'Rs 700' WHERE ticket_type = 'Golden VIP' AND price = 'Rs 350';
    `);
  } catch (e) {
    console.error("Price correction failed (non-blocking):", e);
  }

  // Seed access table inventory (pricing/capacity) with defaults if empty
  try {
    const existing = await storage.getAllTableInventory();
    if (existing.length === 0) {
      const defaults = [
        { tableType: "single_entry", label: "Single Entry", price: 500, pricePerPerson: 500, capacity: 99, maxGuests: 1, minGuests: 1 },
        { tableType: "table_4", label: "Table for 4", price: 2000, pricePerPerson: 500, capacity: 5, maxGuests: 4, minGuests: 1 },
        { tableType: "table_5", label: "Table for 5", price: 2500, pricePerPerson: 500, capacity: 5, maxGuests: 5, minGuests: 1 },
        { tableType: "section_8_12", label: "Section (8–12 guests)", price: 4000, pricePerPerson: 500, capacity: 3, maxGuests: 12, minGuests: 8 },
      ];
      for (const row of defaults) {
        await pool.query(
          `INSERT INTO access_table_inventory (table_type, label, price, price_per_person, capacity, max_guests, min_guests)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (table_type) DO NOTHING`,
          [row.tableType, row.label, row.price, row.pricePerPerson, row.capacity, row.maxGuests, row.minGuests],
        );
      }
    }
  } catch (e) {
    console.error("Access table inventory seed failed (non-blocking):", e);
  }

  // Backfill slugs for events created before slug generation existed,
  // so their public URLs stop showing a raw UUID.
  try {
    const allEvents = await storage.getAllEvents();
    for (const ev of allEvents) {
      if (!ev.slug) {
        await storage.updateEvent(ev.id, {});
      }
    }
  } catch (e) {
    console.error("Event slug backfill failed (non-blocking):", e);
  }

  // Dynamic sitemap — static pages plus every real event, instead of a
  // fixed file that never included event detail pages at all.
  app.get("/sitemap.xml", async (_req, res) => {
    try {
      const staticUrls: { loc: string; priority: string }[] = [
        { loc: "/", priority: "1.0" },
        { loc: "/events", priority: "0.9" },
        { loc: "/access", priority: "0.9" },
        { loc: "/about", priority: "0.8" },
        { loc: "/gallery", priority: "0.7" },
        { loc: "/services", priority: "0.7" },
        { loc: "/events/past", priority: "0.6" },
        { loc: "/contact", priority: "0.6" },
        { loc: "/terms", priority: "0.2" },
        { loc: "/privacy", priority: "0.2" },
        { loc: "/refund", priority: "0.2" },
        { loc: "/age-requirements", priority: "0.2" },
      ];

      const events = await storage.getAllEvents();
      const eventUrls = events.map((e) => ({
        loc: `/events/${e.slug ?? e.id}`,
        priority: e.isPast ? "0.5" : "0.9",
        lastmod: e.createdAt ? new Date(e.createdAt).toISOString().slice(0, 10) : undefined,
      }));

      const allUrls = [...staticUrls, ...eventUrls];
      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        allUrls
          .map(
            (u) =>
              `  <url><loc>https://aftr.events${u.loc}</loc>` +
              ("lastmod" in u && u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : "") +
              `<priority>${u.priority}</priority></url>`,
          )
          .join("\n") +
        `\n</urlset>`;

      res.set({ "Content-Type": "application/xml" }).send(xml);
    } catch (error) {
      console.error("Error generating sitemap:", error);
      res.status(500).end();
    }
  });

  // Configure PostgreSQL session store for persistence
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: true, // Creates the session table automatically
    ttl: 24 * 60 * 60 * 1000, // 24 hours
    tableName: "sessions",
  });

  // Configure session middleware
  app.use(
    session({
      secret: "aftr-admin-session-secret-key-2024", // In production, use environment variable
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      rolling: true, // Reset expiry on activity
      cookie: {
        secure: false, // Set to true in production with HTTPS
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000, // 24 hours
        sameSite: "lax",
      },
      name: "aftr.session.id", // Custom session name
    }),
  );

  // Admin authentication routes
  app.post("/api/admin/login", async (req, res) => {
    const { username, password } = req.body;

    if (username === ADMIN_USERNAME && password === "aftr2025admin") {
      // Temporary simple password
      req.session.isAdmin = true;
      return res.json({ success: true, message: "Logged in successfully" });
    }

    return res.status(401).json({ error: "Invalid credentials" });
  });

  app.post("/api/admin/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ error: "Failed to logout" });
      }
      res.json({ success: true, message: "Logged out successfully" });
    });
  });

  app.get("/api/admin/check", (req, res) => {
    res.json({ isAuthenticated: !!req.session?.isAdmin });
  });

  // Ticket management routes (protected)
  app.post("/api/admin/tickets", requireAuth, async (req, res) => {
    try {
      // Manual tickets get their reference generated here (same format as
      // verified orders, prefixed with the event's volume) unless one is
      // explicitly supplied — typed references risked duplicates/typos.
      const body = { ...req.body };
      if (!body.referenceCode || !String(body.referenceCode).trim()) {
        const event = body.eventId ? await storage.getEvent(body.eventId) : undefined;
        body.referenceCode = await generateTicketRef(
          ticketRefPrefix(event?.volume),
          async (ref) => !!(await storage.getTicketByReference(ref)),
        );
      }
      const rawData = insertTicketSchema.parse(body);
      // Enforce correct price per ticket type
      const correctPrice =
        rawData.ticketType === "Golden VIP" ? "Rs 700" : rawData.price;
      const ticketData = { ...rawData, price: correctPrice };

      // Check if reference code already exists
      const existingTicket = await storage.getTicketByReference(
        ticketData.referenceCode,
      );
      if (existingTicket) {
        return res.status(400).json({ error: "Reference code already exists" });
      }

      const ticket = await storage.createTicket(ticketData);
      res.json({ success: true, ticket });
    } catch (error) {
      console.error("Error creating ticket:", error);
      res.status(500).json({ error: "Failed to create ticket" });
    }
  });

  app.get("/api/admin/tickets", requireAuth, async (req, res) => {
    try {
      const tickets = await storage.getAllTickets();
      res.json({ success: true, tickets });
    } catch (error) {
      console.error("Error fetching tickets:", error);
      res.status(500).json({ error: "Failed to fetch tickets" });
    }
  });

  app.get("/api/admin/tickets/:id", requireAuth, async (req, res) => {
    try {
      const ticket = await storage.getTicket(req.params.id);
      if (!ticket) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      res.json({ success: true, ticket });
    } catch (error) {
      console.error("Error fetching ticket:", error);
      res.status(500).json({ error: "Failed to fetch ticket" });
    }
  });

  // Search ticket by QR code (alternative lookup for scanner)
  app.get("/api/admin/tickets/qr/:qrCode", requireAuth, async (req, res) => {
    try {
      const tickets = await storage.getAllTickets();
      const ticket = tickets.find((t) => t.qrCode === req.params.qrCode);

      if (!ticket) {
        return res.status(404).json({ error: "Ticket not found" });
      }

      res.json({ success: true, ticket });
    } catch (error) {
      console.error("Error fetching ticket by QR:", error);
      res.status(500).json({ error: "Failed to fetch ticket" });
    }
  });

  app.patch("/api/admin/tickets/:id/use", requireAuth, async (req, res) => {
    try {
      const ticket = await storage.markTicketAsUsed(req.params.id);
      if (!ticket) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      res.json({ success: true, ticket });
    } catch (error) {
      console.error("Error marking ticket as used:", error);
      res.status(500).json({ error: "Failed to mark ticket as used" });
    }
  });

  app.patch("/api/admin/tickets/:id/deliver", requireAuth, async (req, res) => {
    try {
      const ticket = await storage.markTicketAsDelivered(req.params.id);
      if (!ticket) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      res.json({ success: true, ticket });
    } catch (error) {
      console.error("Error marking ticket as delivered:", error);
      res.status(500).json({ error: "Failed to mark ticket as delivered" });
    }
  });

  app.delete("/api/admin/tickets/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteTicket(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      res.json({ success: true, message: "Ticket deleted successfully" });
    } catch (error) {
      console.error("Error deleting ticket:", error);
      res.status(500).json({ error: "Failed to delete ticket" });
    }
  });

  // Serve public assets from object storage
  app.get("/public-objects/:filePath(*)", async (req, res) => {
    const filePath = req.params.filePath;
    const objectStorageService = new ObjectStorageService();
    try {
      const file = await objectStorageService.searchPublicObject(filePath);
      if (!file) {
        return res.status(404).json({ error: "File not found" });
      }
      objectStorageService.downloadObject(file, res, 3600, req.headers.range);
    } catch (error) {
      console.error("Error searching for public object:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  });

  await registerCamRoutes(app, requireAuth);

  // Serve private objects (uploaded files)
  app.get("/objects/:objectPath(*)", async (req, res) => {
    // ACCESS CAM files only go out through /api/cam, which checks who's asking
    if (/^\/objects\/cam(-originals|-incoming)?\//i.test(req.path)) return res.sendStatus(404);
    const objectStorageService = new ObjectStorageService();
    try {
      const objectFile = await objectStorageService.getObjectEntityFile(
        req.path,
      );
      objectStorageService.downloadObject(objectFile, res, 3600, req.headers.range);
    } catch (error) {
      console.error("Error fetching object:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      return res.sendStatus(500);
    }
  });

  // Get upload URL for video/file
  app.post("/api/objects/upload", requireAuth, async (req, res) => {
    try {
      const objectStorageService = new ObjectStorageService();
      const fileExtension = req.body.fileExtension || undefined;
      const { uploadURL, objectPath } =
        await objectStorageService.getObjectEntityUploadURL(fileExtension);
      res.json({ uploadURL, objectPath });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  // Event management routes (protected)
  app.get("/api/events", async (req, res) => {
    try {
      const eventsList = await storage.getAllEvents();
      res.json({ success: true, events: eventsList });
    } catch (error) {
      console.error("Error fetching events:", error);
      res.status(500).json({ error: "Failed to fetch events" });
    }
  });

  app.get("/api/events/past", async (req, res) => {
    try {
      const eventsList = await storage.getPastEvents();
      res.json({ success: true, events: eventsList });
    } catch (error) {
      console.error("Error fetching past events:", error);
      res.status(500).json({ error: "Failed to fetch past events" });
    }
  });

  app.get("/api/events/:id", async (req, res) => {
    try {
      const event = (await storage.getEventBySlug(req.params.id)) ?? (await storage.getEvent(req.params.id));
      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }
      const tiers = await storage.getTiersByEvent(event.id);
      res.json({ success: true, event, tiers });
    } catch (error) {
      console.error("Error fetching event:", error);
      res.status(500).json({ error: "Failed to fetch event" });
    }
  });

  app.post("/api/admin/events", requireAuth, async (req, res) => {
    try {
      const eventData = insertEventSchema.parse(req.body);
      const event = await storage.createEvent(eventData);
      res.json({ success: true, event });
    } catch (error) {
      console.error("Error creating event:", error);
      res.status(500).json({ error: "Failed to create event" });
    }
  });

  app.patch("/api/admin/events/:id", requireAuth, async (req, res) => {
    try {
      const event = await storage.updateEvent(req.params.id, req.body);
      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }
      res.json({ success: true, event });
    } catch (error) {
      console.error("Error updating event:", error);
      res.status(500).json({ error: "Failed to update event" });
    }
  });

  app.delete("/api/admin/events/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteEvent(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Event not found" });
      }
      res.json({ success: true, message: "Event deleted successfully" });
    } catch (error) {
      console.error("Error deleting event:", error);
      res.status(500).json({ error: "Failed to delete event" });
    }
  });

  // Event ticket tier routes (protected — public reads happen via /api/events/:id)
  app.post("/api/admin/events/:eventId/tiers", requireAuth, async (req, res) => {
    try {
      const tierData = insertEventTicketTierSchema.parse({ ...req.body, eventId: req.params.eventId });
      const tier = await storage.createTicketTier(tierData);
      res.json({ success: true, tier });
    } catch (error) {
      console.error("Error creating ticket tier:", error);
      res.status(500).json({ error: "Failed to create ticket tier" });
    }
  });

  app.patch("/api/admin/events/tiers/:tierId", requireAuth, async (req, res) => {
    try {
      const tierData = insertEventTicketTierSchema.partial().parse(req.body);
      const tier = await storage.updateTicketTier(req.params.tierId, tierData);
      if (!tier) {
        return res.status(404).json({ error: "Ticket tier not found" });
      }
      res.json({ success: true, tier });
    } catch (error) {
      console.error("Error updating ticket tier:", error);
      res.status(500).json({ error: "Failed to update ticket tier" });
    }
  });

  app.delete("/api/admin/events/tiers/:tierId", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteTicketTier(req.params.tierId);
      if (!deleted) {
        return res.status(404).json({ error: "Ticket tier not found" });
      }
      res.json({ success: true, message: "Ticket tier deleted successfully" });
    } catch (error) {
      console.error("Error deleting ticket tier:", error);
      res.status(500).json({ error: "Failed to delete ticket tier" });
    }
  });

  // Hero slide routes (public)
  app.get("/api/hero-slides", async (req, res) => {
    try {
      const slides = await storage.getActiveHeroSlides();
      res.json({ success: true, slides });
    } catch (error) {
      console.error("Error fetching hero slides:", error);
      res.status(500).json({ error: "Failed to fetch hero slides" });
    }
  });

  // Hero slide management routes (protected)
  app.get("/api/admin/hero-slides", requireAuth, async (req, res) => {
    try {
      const slides = await storage.getAllHeroSlides();
      res.json({ success: true, slides });
    } catch (error) {
      console.error("Error fetching hero slides:", error);
      res.status(500).json({ error: "Failed to fetch hero slides" });
    }
  });

  app.post("/api/admin/hero-slides", requireAuth, async (req, res) => {
    try {
      const slideData = insertHeroSlideSchema.parse(req.body);
      const slide = await storage.createHeroSlide(slideData);
      res.json({ success: true, slide });
    } catch (error) {
      console.error("Error creating hero slide:", error);
      res.status(500).json({ error: "Failed to create hero slide" });
    }
  });

  app.patch("/api/admin/hero-slides/:id", requireAuth, async (req, res) => {
    try {
      const slide = await storage.updateHeroSlide(req.params.id, req.body);
      if (!slide) {
        return res.status(404).json({ error: "Hero slide not found" });
      }
      res.json({ success: true, slide });
    } catch (error) {
      console.error("Error updating hero slide:", error);
      res.status(500).json({ error: "Failed to update hero slide" });
    }
  });

  app.delete("/api/admin/hero-slides/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteHeroSlide(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Hero slide not found" });
      }
      res.json({ success: true, message: "Hero slide deleted successfully" });
    } catch (error) {
      console.error("Error deleting hero slide:", error);
      res.status(500).json({ error: "Failed to delete hero slide" });
    }
  });

  // Gallery photo routes (public)
  app.get("/api/gallery", async (req, res) => {
    try {
      const photos = await storage.getAllGalleryPhotos();
      res.json({ success: true, photos });
    } catch (error) {
      console.error("Error fetching gallery photos:", error);
      res.status(500).json({ error: "Failed to fetch gallery photos" });
    }
  });

  // Gallery photo management routes (protected)
  app.get("/api/admin/gallery", requireAuth, async (req, res) => {
    try {
      const photos = await storage.getAllGalleryPhotos();
      res.json({ success: true, photos });
    } catch (error) {
      console.error("Error fetching gallery photos:", error);
      res.status(500).json({ error: "Failed to fetch gallery photos" });
    }
  });

  app.post("/api/admin/gallery", requireAuth, async (req, res) => {
    try {
      const photoData = insertGalleryPhotoSchema.parse(req.body);
      const photo = await storage.createGalleryPhoto(photoData);
      res.json({ success: true, photo });
    } catch (error) {
      console.error("Error creating gallery photo:", error);
      res.status(500).json({ error: "Failed to create gallery photo" });
    }
  });

  app.patch("/api/admin/gallery/:id", requireAuth, async (req, res) => {
    try {
      const photo = await storage.updateGalleryPhoto(req.params.id, req.body);
      if (!photo) {
        return res.status(404).json({ error: "Gallery photo not found" });
      }
      res.json({ success: true, photo });
    } catch (error) {
      console.error("Error updating gallery photo:", error);
      res.status(500).json({ error: "Failed to update gallery photo" });
    }
  });

  app.delete("/api/admin/gallery/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteGalleryPhoto(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Gallery photo not found" });
      }
      res.json({ success: true, message: "Gallery photo deleted successfully" });
    } catch (error) {
      console.error("Error deleting gallery photo:", error);
      res.status(500).json({ error: "Failed to delete gallery photo" });
    }
  });

  // Public Ticket Purchase routes
  app.post("/api/tickets/purchase", async (req, res) => {
    try {
      const rawPurchase = insertTicketPurchaseSchema.parse(req.body);
      const quantity = rawPurchase.quantity ?? 1;

      // Look up the real price from the event's ticket tiers; fall back to the
      // legacy Golden VIP check for older purchases with no tiers configured.
      let pricePerTicket = rawPurchase.ticketType === "Golden VIP" ? 700 : 350;
      if (rawPurchase.eventId) {
        const tiers = await storage.getTiersByEvent(rawPurchase.eventId);
        const matchedTier = tiers.find((t) => t.name === rawPurchase.ticketType);
        if (matchedTier) pricePerTicket = matchedTier.price;
      }

      const expectedTotal = pricePerTicket * quantity;
      const purchaseData = { ...rawPurchase, price: `Rs ${expectedTotal}` };
      const purchase = await storage.createTicketPurchase(purchaseData);
      res.json({
        success: true,
        purchase,
        message:
          "Purchase request submitted. Please complete payment and wait for verification.",
      });
    } catch (error) {
      console.error("Error creating ticket purchase:", error);
      res.status(500).json({ error: "Failed to submit purchase request" });
    }
  });

  // Get upload URL for payment proof (public)
  app.post("/api/tickets/upload-proof", async (req, res) => {
    try {
      const objectStorageService = new ObjectStorageService();
      const fileExtension = req.body.fileExtension || "jpg";
      const { uploadURL, objectPath } =
        await objectStorageService.getObjectEntityUploadURL(fileExtension);
      res.json({ uploadURL, objectPath });
    } catch (error) {
      console.error("Error getting upload URL for proof:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  // Global admin search — ticket orders, generated tickets, and ACCESS
  // reservations, matched by name/phone/email/reference/pass ID/table.
  // Small dataset for this app, so a straightforward in-memory filter over
  // each table (already the pattern used elsewhere, e.g.
  // getAccessReservationCounts) is simpler than building SQL LIKE queries.
  app.get("/api/admin/search", requireAuth, async (req, res) => {
    try {
      const q = String(req.query.q ?? "").trim().toLowerCase();
      if (q.length < 2) {
        return res.json({ success: true, query: q, purchases: [], tickets: [], accessReservations: [] });
      }

      const [allPurchases, allTickets, allReservations, allEvents] = await Promise.all([
        storage.getAllTicketPurchases(),
        storage.getAllTickets(),
        storage.getAllAccessReservations(),
        storage.getAllEvents(),
      ]);
      const eventNameById = new Map(allEvents.map((e) => [e.id, e.name]));

      const purchases = allPurchases
        .filter((p) =>
          p.customerName.toLowerCase().includes(q) ||
          (p.customerPhone ?? "").toLowerCase().includes(q) ||
          (p.customerEmail ?? "").toLowerCase().includes(q) ||
          p.ticketType.toLowerCase().includes(q),
        )
        .slice(0, 15)
        .map((p) => ({ ...p, eventName: p.eventId ? eventNameById.get(p.eventId) ?? null : null }));

      const tickets = allTickets
        .filter((t) =>
          t.customerName.toLowerCase().includes(q) ||
          (t.customerPhone ?? "").toLowerCase().includes(q) ||
          (t.customerEmail ?? "").toLowerCase().includes(q) ||
          t.referenceCode.toLowerCase().includes(q),
        )
        .slice(0, 15)
        .map((t) => ({ ...t, eventName: t.eventId ? eventNameById.get(t.eventId) ?? null : null }));

      const accessReservations = allReservations
        .map((r) => {
          let guests: { name: string; phone?: string; passId: string }[] = [];
          try { guests = JSON.parse(r.guestsJson); } catch {}
          const matchedGuests = guests.filter((g) =>
            g.name?.toLowerCase().includes(q) ||
            (g.phone ?? "").toLowerCase().includes(q) ||
            g.passId?.toLowerCase().includes(q),
          );
          const tableMatches = r.tableLabel.toLowerCase().includes(q);
          return { reservation: r, matchedGuests, tableMatches };
        })
        .filter((r) => r.matchedGuests.length > 0 || r.tableMatches)
        .slice(0, 15)
        .map(({ reservation, matchedGuests }) => ({ ...reservation, matchedGuests }));

      res.json({ success: true, query: q, purchases, tickets, accessReservations });
    } catch (error) {
      console.error("Error running admin search:", error);
      res.status(500).json({ error: "Search failed" });
    }
  });

  // Admin Ticket Purchase Management routes
  app.get("/api/admin/purchases", requireAuth, async (req, res) => {
    try {
      const purchases = await storage.getAllTicketPurchases();
      res.json({ success: true, purchases });
    } catch (error) {
      console.error("Error fetching purchases:", error);
      res.status(500).json({ error: "Failed to fetch purchases" });
    }
  });

  app.get("/api/admin/purchases/pending", requireAuth, async (req, res) => {
    try {
      const purchases = await storage.getPendingTicketPurchases();
      res.json({ success: true, purchases });
    } catch (error) {
      console.error("Error fetching pending purchases:", error);
      res.status(500).json({ error: "Failed to fetch pending purchases" });
    }
  });

  app.get("/api/admin/purchases/:id", requireAuth, async (req, res) => {
    try {
      const purchase = await storage.getTicketPurchase(req.params.id);
      if (!purchase) {
        return res.status(404).json({ error: "Purchase not found" });
      }
      res.json({ success: true, purchase });
    } catch (error) {
      console.error("Error fetching purchase:", error);
      res.status(500).json({ error: "Failed to fetch purchase" });
    }
  });

  // Verify purchase and create tickets (supports multiple tickets per purchase)
  app.post("/api/admin/purchases/:id/verify", requireAuth, async (req, res) => {
    // Atomically claim the purchase (status pending -> processing in one
    // conditional UPDATE) so two concurrent verify requests — a double
    // click, or two admin tabs — can't both pass the status check and
    // both generate tickets for the same purchase.
    const purchase = await storage.claimPurchaseForProcessing(req.params.id);
    if (!purchase) {
      const existing = await storage.getTicketPurchase(req.params.id);
      if (!existing) return res.status(404).json({ error: "Purchase not found" });
      return res.status(400).json({ error: "Purchase already processed (or being processed)" });
    }

    try {
      const quantity = purchase.quantity || 1;
      // Honor the price the customer was actually quoted at purchase time
      // (already tier-aware — see /api/tickets/purchase) rather than re-deriving it.
      const totalPrice = parseInt(purchase.price.replace(/\D/g, ""), 10) || 350 * quantity;
      const pricePerTicket = Math.round(totalPrice / quantity);
      const tickets = [];

      // Extra guest names for tickets 2..N of a multi-ticket order — the
      // purchaser's own customerName covers ticket 1. Malformed/short JSON
      // just means fewer names than tickets, handled by the fallback below.
      let guestNames: string[] = [];
      if (purchase.guestNamesJson) {
        try {
          const parsed = JSON.parse(purchase.guestNamesJson);
          if (Array.isArray(parsed)) guestNames = parsed.filter((n) => typeof n === "string");
        } catch {}
      }

      const event = purchase.eventId ? await storage.getEvent(purchase.eventId) : undefined;
      const refPrefix = ticketRefPrefix(event?.volume);

      // Create multiple tickets based on quantity (each with unique reference/QR code)
      for (let i = 0; i < quantity; i++) {
        const referenceCode = await generateTicketRef(
          refPrefix,
          async (ref) => !!(await storage.getTicketByReference(ref)),
        );
        const holderName = i === 0 ? purchase.customerName : (guestNames[i - 1]?.trim() || purchase.customerName);

        const ticket = await storage.createTicket({
          eventId: purchase.eventId,
          purchaseId: purchase.id,
          referenceCode,
          customerName: holderName,
          customerEmail: purchase.customerEmail,
          customerPhone: purchase.customerPhone,
          ticketType: purchase.ticketType,
          price: `Rs ${pricePerTicket}`,
          paymentMethod: purchase.paymentMethod,
          deliveryMethod: purchase.deliveryMethod,
        });

        tickets.push(ticket);

        // Append each ticket to Google Sheet for record keeping
        try {
          await appendTicketToSheet({
            timestamp: new Date().toISOString(),
            customerName: holderName,
            customerEmail: purchase.customerEmail,
            customerPhone: purchase.customerPhone,
            ticketType: purchase.ticketType,
            price: `Rs ${pricePerTicket}`,
            paymentMethod: purchase.paymentMethod,
            deliveryMethod: purchase.deliveryMethod,
            referenceCode: referenceCode,
            qrCode: ticket.qrCode,
            eventId: purchase.eventId || "",
            status: "verified",
          });
        } catch (sheetError) {
          console.error(
            "Failed to append to Google Sheet (non-blocking):",
            sheetError,
          );
        }
      }

      // Update purchase with first ticket ID (for backwards compatibility)
      await storage.verifyTicketPurchase(purchase.id, tickets[0].id);

      res.json({
        success: true,
        tickets,
        ticketCount: tickets.length,
        message: `${tickets.length} ticket${tickets.length > 1 ? "s" : ""} created successfully. Ready for delivery.`,
        deliveryMethod: purchase.deliveryMethod,
      });
    } catch (error) {
      console.error("Error verifying purchase:", error);
      // Revert the claim so this purchase isn't stuck in "processing"
      // forever with no way for admin to retry — but only if it's still
      // sitting at "processing" (i.e. the failure happened before
      // verifyTicketPurchase actually completed; don't clobber a purchase
      // that already succeeded and failed on something after that).
      try {
        const current = await storage.getTicketPurchase(req.params.id);
        if (current?.status === "processing") {
          await storage.updateTicketPurchase(req.params.id, { status: "pending" });
        }
      } catch (revertError) {
        console.error("Error reverting stuck purchase to pending:", revertError);
      }
      res.status(500).json({ error: "Failed to verify purchase — please try again" });
    }
  });

  // Send ticket via email using Gmail SMTP
  app.post(
    "/api/admin/tickets/:id/send-email",
    requireAuth,
    async (req, res) => {
      try {
        const ticket = await storage.getTicket(req.params.id);
        if (!ticket) {
          return res.status(404).json({ error: "Ticket not found" });
        }

        if (!ticket.customerEmail) {
          return res
            .status(400)
            .json({ error: "No email address for this ticket" });
        }

        const gmailUser =
          process.env.GMAIL_USER || "afterdarksocials@gmail.com";
        const gmailAppPassword = process.env.GMAIL_APP_PASSWORD;

        if (!gmailAppPassword) {
          return res.status(400).json({
            error:
              "Gmail app password not configured. Please add GMAIL_APP_PASSWORD secret.",
          });
        }

        const transporter = nodemailer.createTransport({
          service: "gmail",
          auth: {
            user: gmailUser,
            pass: gmailAppPassword,
          },
        });

        const mailOptions = {
          from: `"AFTR" <${gmailUser}>`,
          to: ticket.customerEmail,
          subject: "🔥 VOL.2 | Your AFTR Ticket is Ready!",
          html: `
          <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: linear-gradient(180deg, #0a0a0a 0%, #1a0808 100%); color: #ffffff; padding: 0;">
            <!-- Header Banner -->
            <div style="background: linear-gradient(135deg, #c72d28 0%, #8b1f1b 50%, #0a0a0a 100%); padding: 30px; text-align: center; border-bottom: 3px solid #c72d28;">
              <div style="font-size: 48px; font-weight: 900; letter-spacing: 8px; color: #fff; text-shadow: 2px 2px 4px rgba(0,0,0,0.5);">AFTR</div>
              <div style="font-size: 24px; font-weight: 300; letter-spacing: 12px; color: #fff; margin-top: 5px;">VOL.2</div>
            </div>
            
            <!-- Ticket Body -->
            <div style="padding: 40px 30px;">
              <div style="text-align: center; margin-bottom: 30px;">
                <p style="color: #c72d28; font-size: 14px; letter-spacing: 3px; margin: 0;">ADMIT ONE</p>
                <h2 style="color: #ffffff; font-size: 24px; margin: 10px 0;">${ticket.customerName}</h2>
              </div>
              
              <!-- Ticket Details Card -->
              <div style="background: rgba(199, 45, 40, 0.1); border: 2px dashed #c72d28; border-radius: 0; padding: 25px; margin: 20px 0;">
                <table style="width: 100%; border-collapse: collapse;">
                  <tr>
                    <td style="padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,0.1);">
                      <span style="color: #888; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Reference</span><br>
                      <span style="color: #c72d28; font-size: 20px; font-weight: bold; font-family: monospace;">${ticket.referenceCode}</span>
                    </td>
                    <td style="padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,0.1); text-align: right;">
                      <span style="color: #888; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Type</span><br>
                      <span style="color: #fff; font-size: 16px;">${ticket.ticketType}</span>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 0;">
                      <span style="color: #888; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">QR Code</span><br>
                      <span style="color: #fff; font-size: 14px; font-family: monospace;">${ticket.qrCode}</span>
                    </td>
                    <td style="padding: 12px 0; text-align: right;">
                      <span style="color: #888; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Price</span><br>
                      <span style="color: #c72d28; font-size: 20px; font-weight: bold;">${ticket.ticketType === "Golden VIP" && ticket.price === "Rs 350" ? "Rs 700" : ticket.price}</span>
                    </td>
                  </tr>
                </table>
              </div>
              
              <!-- Event Info -->
              <div style="background: #0a0a0a; border-left: 4px solid #c72d28; padding: 20px; margin: 25px 0;">
                <div style="display: flex; justify-content: space-between;">
                  <div>
                    <p style="color: #888; font-size: 11px; margin: 0; text-transform: uppercase; letter-spacing: 1px;">Date</p>
                    <p style="color: #fff; font-size: 16px; margin: 5px 0 15px 0; font-weight: bold;">JAN 30, 2026</p>
                    
                    <p style="color: #888; font-size: 11px; margin: 0; text-transform: uppercase; letter-spacing: 1px;">Time</p>
                    <p style="color: #fff; font-size: 16px; margin: 5px 0 0 0; font-weight: bold;">10PM - 4AM</p>
                  </div>
                  <div style="text-align: right;">
                    <p style="color: #888; font-size: 11px; margin: 0; text-transform: uppercase; letter-spacing: 1px;">Venue</p>
                    <p style="color: #fff; font-size: 16px; margin: 5px 0 0 0; font-weight: bold;">SHOTZ</p>
                    <p style="color: #888; font-size: 14px; margin: 3px 0 0 0;">Flic en Flac</p>
                  </div>
                </div>
              </div>
              
              <p style="color: #666; text-align: center; font-size: 13px; margin-top: 30px;">
                Screenshot this ticket. Show at the door for entry.
              </p>
            </div>
            
            <!-- Footer -->
            <div style="background: #0a0a0a; text-align: center; padding: 25px; border-top: 1px solid #222;">
              <p style="color: #c72d28; font-style: italic; font-size: 14px; margin: 0; letter-spacing: 2px;">The Rave That Keeps The City Awake</p>
              <p style="color: #444; font-size: 11px; margin-top: 15px;">© 2026 AFTR · After Dark Socials</p>
            </div>
          </div>
        `,
        };

        await transporter.sendMail(mailOptions);
        await storage.markTicketAsDelivered(ticket.id);

        res.json({
          success: true,
          message: "Ticket sent via email successfully",
        });
      } catch (error) {
        console.error("Error sending ticket email:", error);
        res.status(500).json({ error: "Failed to send ticket email" });
      }
    },
  );

  // Reject purchase
  app.post("/api/admin/purchases/:id/reject", requireAuth, async (req, res) => {
    try {
      const { reason } = req.body;
      const purchase = await storage.rejectTicketPurchase(
        req.params.id,
        reason || "Payment not verified",
      );
      if (!purchase) {
        return res.status(404).json({ error: "Purchase not found" });
      }
      res.json({ success: true, purchase, message: "Purchase rejected" });
    } catch (error) {
      console.error("Error rejecting purchase:", error);
      res.status(500).json({ error: "Failed to reject purchase" });
    }
  });

  app.delete("/api/admin/purchases/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteTicketPurchase(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: "Purchase not found" });
      }
      res.json({ success: true, message: "Purchase deleted successfully" });
    } catch (error) {
      console.error("Error deleting purchase:", error);
      res.status(500).json({ error: "Failed to delete purchase" });
    }
  });

  // Scan/validate ticket by QR code
  app.get("/api/admin/scan/:qrCode", requireAuth, async (req, res) => {
    try {
      const ticket = await storage.getTicketByQrCode(req.params.qrCode);
      if (!ticket) {
        return res.status(404).json({ error: "Invalid ticket", valid: false });
      }

      res.json({
        success: true,
        valid: true,
        ticket,
        alreadyUsed: ticket.isUsed,
        message: ticket.isUsed
          ? `Ticket already used at ${ticket.usedAt?.toLocaleString()}`
          : "Valid ticket - ready for check-in",
      });
    } catch (error) {
      console.error("Error scanning ticket:", error);
      res.status(500).json({ error: "Failed to validate ticket" });
    }
  });

  // ─── Table-based ACCESS routes ────────────────────────────────────────────
  // Pricing/capacity now lives in the access_table_inventory table (admin-editable
  // via /api/admin/access/inventory) instead of a hardcoded const.

  // Every ACCESS pass ID already issued — new IDs are checked against this
  // so admin-issued and public passes can never share an ID.
  async function usedPassIds(): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const r of await storage.getAllAccessReservations()) {
      try {
        for (const g of JSON.parse(r.guestsJson) as { passId?: string }[]) if (g.passId) ids.add(g.passId);
      } catch {}
    }
    return ids;
  }

  // First table number from `start` whose guest pass IDs are all unused.
  function freeTableNumber(used: Set<string>, start: number, guestCount: number, makeId: (table: number, guest: number) => string): number {
    let table = start;
    while (Array.from({ length: guestCount }, (_, i) => makeId(table, i + 1)).some((id) => used.has(id))) table++;
    return table;
  }

  app.get("/api/access/capacity", async (_req, res) => {
    try {
      const inventory = await storage.getAllTableInventory();
      const currentEvent = await storage.getUpcomingAccessEvent();
      const counts = await storage.getAccessReservationCounts(currentEvent?.id);
      const result: Record<string, object> = {};
      for (const config of inventory) {
        const confirmed = counts[config.tableType]?.confirmed ?? 0;
        const pending = counts[config.tableType]?.pending ?? 0;
        // A manual override replaces the real confirmed count entirely —
        // admin can hold/free tables independent of actual reservation rows.
        const used = config.manualUsed ?? confirmed;
        result[config.tableType] = {
          ...config,
          used,
          confirmed,
          pending,
          available: config.capacity - used,
        };
      }
      res.json(result);
    } catch (error) {
      console.error("Error fetching access capacity:", error);
      res.status(500).json({ error: "Failed to fetch access capacity" });
    }
  });

  // Table options (ticket types) for the current edition, with availability.
  app.get("/api/access/ticket-types", async (_req, res) => {
    try {
      const currentEvent = await storage.getUpcomingAccessEvent();
      if (!currentEvent) return res.json({ success: true, ticketTypes: [] });
      const [types, counts] = await Promise.all([
        storage.getAccessTicketTypes(currentEvent.id),
        storage.getAccessTicketTypeCounts(currentEvent.id),
      ]);
      res.json({ success: true, ticketTypes: types.map((t) => withAvailability(t, counts[t.id])) });
    } catch (error) {
      console.error("Error fetching access ticket types:", error);
      res.status(500).json({ error: "Failed to fetch ticket types" });
    }
  });

  app.post("/api/access/apply", async (req, res) => {
    const { tableType, ticketTypeId, guests } = req.body;
    if (!Array.isArray(guests) || guests.length === 0) {
      return res.status(400).json({ error: "Guests required" });
    }
    try {
      const currentEvent = await storage.getUpcomingAccessEvent();

      // Table booking against one of this edition's ticket types
      if (ticketTypeId) {
        const type = await storage.getAccessTicketType(ticketTypeId);
        if (!type || !currentEvent || type.eventId !== currentEvent.id || !isOnSale(type)) {
          return res.status(400).json({ error: "This option is no longer available" });
        }
        // A group option takes every member's name. Just the booker is still
        // accepted (a page left open from before), and approval fills the rest.
        if (isSoloType(type)) {
          const named = (guests as { name?: string }[]).every((g) => g.name?.trim());
          if (!named || (guests.length !== 1 && guests.length !== soloPassCount(type))) {
            return res.status(400).json({ error: "Please enter a name for everyone on this ticket" });
          }
        } else if (guests.length < type.minGuests || guests.length > type.maxGuests) {
          return res.status(400).json({ error: `This option is for ${type.minGuests}–${type.maxGuests} guests` });
        }
        const counts = await storage.getAccessTicketTypeCounts(currentEvent.id);
        if (withAvailability(type, counts[type.id]).available <= 0) {
          return res.status(400).json({ error: "This table option is fully booked" });
        }
        const prefix = accessPassPrefix(type);
        const makeId = (table: number, guest: number) => `ACC-${prefix}-${table}${String(guest).padStart(3, "0")}`;
        const tableNumber = freeTableNumber(
          await usedPassIds(),
          (await storage.countReservationsByTicketType(type.id)) + 1,
          guests.length,
          makeId,
        );
        const guestsWithPassIds = (guests as { name: string; phone?: string }[]).map((g, i) => ({
          name: g.name,
          phone: g.phone ?? "",
          passId: makeId(tableNumber, i + 1),
        }));
        await storage.createAccessReservation({
          tableType: type.area,
          tableLabel: accessTicketTypeFullLabel(type),
          guestsJson: JSON.stringify(guestsWithPassIds),
          eventId: currentEvent.id,
          ticketTypeId: type.id,
        });
        return res.json({ success: true });
      }

      // Solo entry (and any legacy inventory-based table type)
      const config = tableType ? await storage.getTableInventory(tableType) : undefined;
      if (!config) {
        return res.status(400).json({ error: "Invalid table type" });
      }
      const counts = await storage.getAccessReservationCounts(currentEvent?.id);
      if ((config.manualUsed ?? counts[tableType]?.confirmed ?? 0) >= config.capacity) {
        return res.status(400).json({ error: "This table type is fully booked" });
      }
      // Assign the next table number for this type (non-rejected count + 1)
      // Generate server-side pass IDs: ACC-[tableNumber][guestIndex padded 3 digits]
      const makeId = (table: number, guest: number) => `ACC-${table}${String(guest).padStart(3, "0")}`;
      const tableNumber = freeTableNumber(
        await usedPassIds(),
        (await storage.getReservationCountByType(tableType)) + 1,
        guests.length,
        makeId,
      );
      const guestsWithPassIds = (guests as { name: string; phone?: string }[]).map((g, i) => ({
        name: g.name,
        phone: g.phone ?? "",
        passId: makeId(tableNumber, i + 1),
      }));
      await storage.createAccessReservation({
        tableType,
        tableLabel: config.label,
        guestsJson: JSON.stringify(guestsWithPassIds),
        eventId: currentEvent?.id ?? null,
      });
      res.json({ success: true });
    } catch (error) {
      console.error("Error applying for access:", error);
      res.status(500).json({ error: "Failed to apply" });
    }
  });

  // ─── Admin ACCESS reservation routes ───────────────────────────────────────
  app.get("/api/admin/access/reservations", requireAuth, async (_req, res) => {
    try {
      // The reservations list itself stays unfiltered (admin can see full
      // history), but counts are scoped to the current edition to match
      // what the public capacity numbers show.
      const reservations = await storage.getAllAccessReservations();
      const currentEvent = await storage.getUpcomingAccessEvent();
      const counts = await storage.getAccessReservationCounts(currentEvent?.id);
      res.json({ success: true, reservations, counts });
    } catch (error) {
      console.error("Error fetching access reservations:", error);
      res.status(500).json({ error: "Failed to fetch reservations" });
    }
  });

  app.delete("/api/admin/access/reservations", requireAuth, async (_req, res) => {
    try {
      const count = await storage.deleteAllAccessReservations();
      res.json({ success: true, message: `${count} reservation(s) cleared` });
    } catch (error) {
      console.error("Error clearing access reservations:", error);
      res.status(500).json({ error: "Failed to clear reservations" });
    }
  });

  app.put("/api/admin/access/:id/approve", requireAuth, async (req, res) => {
    try {
      const pending = await storage.getAccessReservation(req.params.id);
      if (!pending) return res.status(404).json({ error: "Reservation not found" });

      // An already-approved group booking can be approved again to generate
      // its missing passes; it already holds its slot.
      const alreadyApproved = pending.status === "approved";
      const type = pending.ticketTypeId ? await storage.getAccessTicketType(pending.ticketTypeId) : undefined;

      // Re-check capacity at approval time — the apply-time check only
      // guards against overbooking at submission, not at approval, so two
      // pending reservations for the last slot could otherwise both get
      // approved.
      if (alreadyApproved) {
        // no capacity check
      } else if (pending.ticketTypeId) {
        if (type && pending.eventId) {
          const counts = await storage.getAccessTicketTypeCounts(pending.eventId);
          if (withAvailability(type, counts[type.id]).available <= 0) {
            return res.status(400).json({ error: "This table option is now fully booked — cannot approve." });
          }
        }
      } else {
        const config = await storage.getTableInventory(pending.tableType);
        if (config) {
          const counts = await storage.getAccessReservationCounts(pending.eventId ?? undefined);
          if ((counts[pending.tableType]?.confirmed ?? 0) >= config.capacity) {
            return res.status(400).json({ error: "This table type is now fully booked — cannot approve." });
          }
        }
      }

      // Group option: turn the booker into one numbered pass per person.
      const passCount = type ? soloPassCount(type) : 1;
      const booked: { name: string; phone?: string; passId: string }[] = (() => {
        try { return JSON.parse(pending.guestsJson); } catch { return []; }
      })();
      if (type && passCount > 1 && booked.length === 1) {
        const [booker] = booked;
        const used = await usedPassIds();
        const base = booker.passId.slice(0, -3);
        let seat = 1;
        const group = Array.from({ length: passCount }, (_, i) => {
          const name = `${booker.name} ${i + 1}`;
          if (i === 0) return { ...booker, name };
          let passId: string;
          do { passId = `${base}${String(++seat).padStart(3, "0")}`; } while (used.has(passId));
          return { name, phone: "", passId };
        });
        await storage.updateAccessReservationGuests(pending.id, JSON.stringify(group));
      }

      const reservation = alreadyApproved
        ? await storage.getAccessReservation(req.params.id)
        : await storage.approveAccessReservation(req.params.id);
      if (!reservation) return res.status(404).json({ error: "Reservation not found" });

      // Date/venue come from the edition this reservation was made for.
      const reservationEvent = reservation.eventId
        ? await storage.getAccessEvent(reservation.eventId)
        : await storage.getUpcomingAccessEvent();
      const eventDate = reservationEvent?.date || "TBA";
      const eventVenue = reservationEvent?.venue || "TBA";

      // Build per-guest WhatsApp URLs for admin to dispatch manually
      const guests: { name: string; phone?: string; passId: string }[] = (() => {
        try { return JSON.parse(reservation.guestsJson); } catch { return []; }
      })();

      const whatsappUrls = guests
        .filter((g) => g.phone?.trim())
        .map((g) => {
          const clean = (g.phone ?? "").replace(/[\s\-\+\(\)]/g, "");
          const msg =
            `Your ACCESS pass has been confirmed.\n\n` +
            `Name: ${g.name.toUpperCase()}\n` +
            `Table: ${reservation.tableLabel.toUpperCase()}\n` +
            `Date: ${eventDate}\n` +
            `Venue: ${eventVenue}\n` +
            `Pass ID: ${g.passId}\n\n` +
            `Present this pass at the door.\n` +
            `After Dark Socials · @afterdarksocials.mu`;
          return {
            name: g.name,
            passId: g.passId,
            url: `https://wa.me/${clean}?text=${encodeURIComponent(msg)}`,
          };
        });

      res.json({ success: true, reservation, whatsappUrls });
    } catch (error) {
      console.error("Error approving reservation:", error);
      res.status(500).json({ error: "Failed to approve" });
    }
  });

  app.post("/api/admin/access/single", requireAuth, async (req, res) => {
    const { name, phone, tableType, ticketTypeId, tableNumber, notes } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Name required" });

    let passIds: string[];
    let tableLabel: string;
    let reservationTableType: string;
    let accessEvent: Awaited<ReturnType<typeof storage.getAccessEvent>>;

    if (ticketTypeId) {
      const type = await storage.getAccessTicketType(ticketTypeId);
      if (!type) return res.status(400).json({ error: "Invalid table option" });
      accessEvent = await storage.getAccessEvent(type.eventId);
      if (isSoloType(type)) {
        // Solo option (e.g. "Entry + Free Mask"): no table — same pass ID
        // format as public solo bookings, next free number. Group options
        // get one pass per person.
        const count = soloPassCount(type);
        const makeId = (n: number, guest: number) => `ACC-${accessPassPrefix(type)}-${n}${String(guest).padStart(3, "0")}`;
        const n = freeTableNumber(await usedPassIds(), (await storage.countReservationsByTicketType(type.id)) + 1, count, makeId);
        passIds = Array.from({ length: count }, (_, i) => makeId(n, i + 1));
        tableLabel = accessTicketTypeFullLabel(type);
        reservationTableType = type.area;
      } else {
      const tNum = parseInt(tableNumber, 10);
      if (isNaN(tNum) || tNum < 1) {
        return res.status(400).json({ error: "Invalid table number" });
      }
      // Next free seat on that table (…001, …002, …) so a pass never
      // duplicates one already issued.
      const used = await usedPassIds();
      let seat = 1;
      while (used.has(`ACC-${accessPassPrefix(type)}-${tNum}${String(seat).padStart(3, "0")}`)) seat++;
      passIds = [`ACC-${accessPassPrefix(type)}-${tNum}${String(seat).padStart(3, "0")}`];
      tableLabel = `${accessTicketTypeFullLabel(type)} #${tNum}`;
      reservationTableType = type.area;
      }
    } else if (tableType === "single_entry") {
      const inventoryConfig = await storage.getTableInventory(tableType);
      if (!inventoryConfig) return res.status(400).json({ error: "Invalid table type" });
      accessEvent = await storage.getUpcomingAccessEvent();
      const used = await usedPassIds();
      let n = (await storage.countAdminSinglePassesByType("single_entry")) + 1;
      while (used.has(`ACC-SE${n.toString().padStart(3, "0")}`)) n++;
      passIds = [`ACC-SE${n.toString().padStart(3, "0")}`];
      tableLabel = "Solo Entry";
      reservationTableType = "single_entry";
    } else {
      return res.status(400).json({ error: "Pick Solo Entry or a table option" });
    }

    const passId = passIds[0];
    const guests = passIds.map((id, i) => ({
      name: passIds.length > 1 ? `${(name as string).trim()} ${i + 1}` : (name as string).trim(),
      phone: i === 0 ? phone?.trim() ?? "" : "",
      passId: id,
      notes: notes?.trim() ?? "",
    }));
    try {
      const reservation = await storage.createAdminSinglePass({
        tableType: reservationTableType,
        tableLabel,
        guestsJson: JSON.stringify(guests),
        eventId: accessEvent?.id ?? null,
        ticketTypeId: ticketTypeId || null,
      });
      let whatsappUrl: string | null = null;
      if (phone?.trim()) {
        const eventDate = accessEvent?.date || "TBA";
        const eventVenue = accessEvent?.venue || "TBA";
        const clean = (phone as string).replace(/[\s\-\+\(\)]/g, "");
        const msg =
          `Your ACCESS pass is confirmed.\n\n` +
          `Name: ${(name as string).toUpperCase()}\n` +
          `Table: ${tableLabel.toUpperCase()}\n` +
          `Date: ${eventDate}\n` +
          `Venue: ${eventVenue}\n` +
          `Pass ID: ${passId}\n\n` +
          `Your pass has been attached to this message.\n\n` +
          `After Dark Socials · @afterdarksocials.mu`;
        whatsappUrl = `https://wa.me/${clean}?text=${encodeURIComponent(msg)}`;
      }
      res.json({ success: true, reservation, passId, guests, tableLabel, whatsappUrl });
    } catch (error) {
      console.error("Error creating single pass:", error);
      res.status(500).json({ error: "Failed to create pass" });
    }
  });

  // Rename the people on a booking. Pass IDs and phone numbers stay as they are.
  app.patch("/api/admin/access/:id/guests", requireAuth, async (req, res) => {
    try {
      const reservation = await storage.getAccessReservation(req.params.id);
      if (!reservation) return res.status(404).json({ error: "Reservation not found" });
      const guests: { name: string }[] = JSON.parse(reservation.guestsJson);
      const { names } = req.body;
      if (!Array.isArray(names) || names.length !== guests.length || !names.every((n) => typeof n === "string" && n.trim())) {
        return res.status(400).json({ error: "Every guest needs a name" });
      }
      const renamed = guests.map((g, i) => ({ ...g, name: names[i].trim() }));
      await storage.updateAccessReservationGuests(reservation.id, JSON.stringify(renamed));
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating guest names:", error);
      res.status(500).json({ error: "Failed to update names" });
    }
  });

  app.delete("/api/admin/access/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteAccessReservation(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Reservation not found" });
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting reservation:", error);
      res.status(500).json({ error: "Failed to delete reservation" });
    }
  });

  app.put("/api/admin/access/:id/reject", requireAuth, async (req, res) => {
    try {
      const reservation = await storage.rejectAccessReservation(req.params.id);
      if (!reservation) return res.status(404).json({ error: "Reservation not found" });
      res.json({ success: true, reservation });
    } catch (error) {
      console.error("Error rejecting reservation:", error);
      res.status(500).json({ error: "Failed to reject" });
    }
  });

  // ─── ACCESS table pricing/capacity management (protected) ─────────────────
  app.get("/api/admin/access/inventory", requireAuth, async (_req, res) => {
    try {
      const inventory = await storage.getAllTableInventory();
      res.json({ success: true, inventory });
    } catch (error) {
      console.error("Error fetching table inventory:", error);
      res.status(500).json({ error: "Failed to fetch table inventory" });
    }
  });

  app.patch("/api/admin/access/inventory/:tableType", requireAuth, async (req, res) => {
    try {
      const { label, price, pricePerPerson, capacity, maxGuests, minGuests, manualUsed } = req.body;
      const row = await storage.updateTableInventory(req.params.tableType, {
        label, price, pricePerPerson, capacity, maxGuests, minGuests, manualUsed,
      });
      if (!row) return res.status(404).json({ error: "Table type not found" });
      res.json({ success: true, inventory: row });
    } catch (error) {
      console.error("Error updating table inventory:", error);
      res.status(500).json({ error: "Failed to update table inventory" });
    }
  });

  // ─── ACCESS events (editions) ──────────────────────────────────────────────
  app.get("/api/access/current", async (_req, res) => {
    try {
      const event = await storage.getUpcomingAccessEvent();
      res.json({ success: true, event: event ?? null });
    } catch (error) {
      console.error("Error fetching current access event:", error);
      res.status(500).json({ error: "Failed to fetch current access event" });
    }
  });

  app.get("/api/access/past", async (_req, res) => {
    try {
      const events = await storage.getPastAccessEvents();
      res.json({ success: true, events });
    } catch (error) {
      console.error("Error fetching past access events:", error);
      res.status(500).json({ error: "Failed to fetch past access events" });
    }
  });

  app.get("/api/admin/access/events", requireAuth, async (_req, res) => {
    try {
      const events = await storage.getAllAccessEvents();
      res.json({ success: true, events });
    } catch (error) {
      console.error("Error fetching access events:", error);
      res.status(500).json({ error: "Failed to fetch access events" });
    }
  });

  app.post("/api/admin/access/events", requireAuth, async (req, res) => {
    try {
      const eventData = insertAccessEventSchema.parse(req.body);
      const event = await storage.createAccessEvent(eventData);
      res.json({ success: true, event });
    } catch (error) {
      console.error("Error creating access event:", error);
      res.status(500).json({ error: "Failed to create access event" });
    }
  });

  app.patch("/api/admin/access/events/:id", requireAuth, async (req, res) => {
    try {
      const eventData = insertAccessEventSchema.partial().parse(req.body);
      const event = await storage.updateAccessEvent(req.params.id, eventData);
      if (!event) return res.status(404).json({ error: "Access event not found" });
      res.json({ success: true, event });
    } catch (error) {
      console.error("Error updating access event:", error);
      res.status(500).json({ error: "Failed to update access event" });
    }
  });

  app.delete("/api/admin/access/events/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteAccessEvent(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Access event not found" });
      res.json({ success: true, message: "Access event deleted successfully" });
    } catch (error) {
      console.error("Error deleting access event:", error);
      res.status(500).json({ error: "Failed to delete access event" });
    }
  });

  // ─── ACCESS ticket types (table options per edition) ───────────────────────
  // All types across every edition — the admin reservations page uses this to
  // label and filter bookings for any edition.
  app.get("/api/admin/access/ticket-types", requireAuth, async (_req, res) => {
    try {
      const all = await storage.getAllAccessTicketTypes();
      const eventIds = Array.from(new Set(all.map((t) => t.eventId)));
      const countsByEvent = Object.fromEntries(
        await Promise.all(eventIds.map(async (id) => [id, await storage.getAccessTicketTypeCounts(id)] as const)),
      );
      res.json({ success: true, ticketTypes: all.map((t) => withAvailability(t, countsByEvent[t.eventId]?.[t.id])) });
    } catch (error) {
      console.error("Error fetching ticket types:", error);
      res.status(500).json({ error: "Failed to fetch ticket types" });
    }
  });

  const parseTicketTypeBody = (body: any, eventId: string) => {
    const pricingMode = body.pricingMode === "per_person" ? "per_person" : "flat";
    const minGuests = Math.max(1, parseInt(body.minGuests, 10) || 1);
    const maxGuests = Math.max(minGuests, parseInt(body.maxGuests, 10) || minGuests);
    const manualUsedRaw = body.manualUsed;
    return insertAccessTicketTypeSchema.parse({
      eventId,
      area: body.area === ACCESS_SOLO_AREA || (ACCESS_AREAS as readonly string[]).includes(body.area) ? body.area : "vip_lounge",
      label: String(body.label ?? "").trim() || `Table for ${maxGuests}`,
      minGuests,
      maxGuests,
      pricingMode,
      price: Math.max(0, parseInt(body.price, 10) || 0),
      capacity: Math.max(0, parseInt(body.capacity, 10) || 0),
      manualUsed: manualUsedRaw === null || manualUsedRaw === "" || manualUsedRaw === undefined
        ? null
        : Math.max(0, parseInt(manualUsedRaw, 10) || 0),
      order: parseInt(body.order, 10) || 0,
      description: String(body.description ?? "").trim() || null,
      availableUntil: body.availableUntil ? body.availableUntil : null,
    });
  };

  app.post("/api/admin/access/events/:id/ticket-types", requireAuth, async (req, res) => {
    try {
      const event = await storage.getAccessEvent(req.params.id);
      if (!event) return res.status(404).json({ error: "Access event not found" });
      const type = await storage.createAccessTicketType(parseTicketTypeBody(req.body, event.id));
      res.json({ success: true, ticketType: type });
    } catch (error) {
      console.error("Error creating ticket type:", error);
      res.status(400).json({ error: "Failed to create ticket type" });
    }
  });

  app.patch("/api/admin/access/ticket-types/:id", requireAuth, async (req, res) => {
    try {
      const existing = await storage.getAccessTicketType(req.params.id);
      if (!existing) return res.status(404).json({ error: "Ticket type not found" });
      const { eventId: _ignored, ...data } = parseTicketTypeBody({ ...existing, ...req.body }, existing.eventId);
      const type = await storage.updateAccessTicketType(existing.id, data);
      res.json({ success: true, ticketType: type });
    } catch (error) {
      console.error("Error updating ticket type:", error);
      res.status(400).json({ error: "Failed to update ticket type" });
    }
  });

  app.delete("/api/admin/access/ticket-types/:id", requireAuth, async (req, res) => {
    try {
      const deleted = await storage.deleteAccessTicketType(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Ticket type not found" });
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting ticket type:", error);
      res.status(500).json({ error: "Failed to delete ticket type" });
    }
  });

  // Copy every ticket type from the most recent other edition that has any.
  app.post("/api/admin/access/events/:id/ticket-types/copy-last", requireAuth, async (req, res) => {
    try {
      const event = await storage.getAccessEvent(req.params.id);
      if (!event) return res.status(404).json({ error: "Access event not found" });
      const all = await storage.getAllAccessTicketTypes();
      const editions = (await storage.getAllAccessEvents()).filter((e) => e.id !== event.id);
      const source = editions.find((e) => all.some((t) => t.eventId === e.id));
      if (!source) return res.status(404).json({ error: "No other edition has ticket types to copy" });
      const toCopy = all.filter((t) => t.eventId === source.id);
      for (const t of toCopy) {
        await storage.createAccessTicketType({
          eventId: event.id,
          area: t.area,
          label: t.label,
          minGuests: t.minGuests,
          maxGuests: t.maxGuests,
          pricingMode: t.pricingMode,
          price: t.price,
          capacity: t.capacity,
          manualUsed: null,
          order: t.order,
          description: t.description,
          // Deadlines belong to the old night — set new ones per edition.
          availableUntil: null,
        });
      }
      res.json({ success: true, copied: toCopy.length, from: source.name });
    } catch (error) {
      console.error("Error copying ticket types:", error);
      res.status(500).json({ error: "Failed to copy ticket types" });
    }
  });

  // Starter set: Table for 4, Table for 5 and Section 8–12 in each area,
  // priced from the old global table pricing. Admin adjusts afterwards.
  app.post("/api/admin/access/events/:id/ticket-types/standard-set", requireAuth, async (req, res) => {
    try {
      const event = await storage.getAccessEvent(req.params.id);
      if (!event) return res.status(404).json({ error: "Access event not found" });
      const inv = Object.fromEntries((await storage.getAllTableInventory()).map((r) => [r.tableType, r]));
      const templates = [
        { label: "Table for 4", minGuests: 4, maxGuests: 4, pricingMode: "flat", price: inv.table_4?.price ?? 0, capacity: inv.table_4?.capacity ?? 1 },
        { label: "Table for 5", minGuests: 5, maxGuests: 5, pricingMode: "flat", price: inv.table_5?.price ?? 0, capacity: inv.table_5?.capacity ?? 1 },
        { label: "Section (8–12 guests)", minGuests: 8, maxGuests: 12, pricingMode: "per_person", price: inv.section_8_12?.pricePerPerson ?? inv.section_8_12?.price ?? 0, capacity: inv.section_8_12?.capacity ?? 1 },
      ];
      let order = 0;
      for (const area of ACCESS_AREAS) {
        for (const t of templates) {
          await storage.createAccessTicketType({ eventId: event.id, area, ...t, manualUsed: null, order: order++ });
        }
      }
      res.json({ success: true, created: order });
    } catch (error) {
      console.error("Error creating standard ticket types:", error);
      res.status(500).json({ error: "Failed to create ticket types" });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}

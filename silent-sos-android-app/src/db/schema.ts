import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const trustedContacts = pgTable("trusted_contacts", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  phone: varchar("phone", { length: 40 }).notNull(),
  relationship: varchar("relationship", { length: 80 }).notNull().default("Trusted contact"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sosAlerts = pgTable("sos_alerts", {
  id: uuid("id").defaultRandom().primaryKey(),
  triggerSource: varchar("trigger_source", { length: 80 }).notNull(),
  status: varchar("status", { length: 40 }).notNull().default("level_1_sent"),
  level: integer("level").notNull().default(1),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  accuracy: doublePrecision("accuracy"),
  mapsUrl: text("maps_url"),
  cancelWindowSeconds: integer("cancel_window_seconds").notNull().default(10),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  canceledAt: timestamp("canceled_at", { withTimezone: true }),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  acknowledgedByContactId: uuid("acknowledged_by_contact_id").references(() => trustedContacts.id, {
    onDelete: "set null",
  }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const alertDeliveries = pgTable("alert_deliveries", {
  id: uuid("id").defaultRandom().primaryKey(),
  alertId: uuid("alert_id")
    .notNull()
    .references(() => sosAlerts.id, { onDelete: "cascade" }),
  contactId: uuid("contact_id")
    .notNull()
    .references(() => trustedContacts.id, { onDelete: "restrict" }),
  channel: varchar("channel", { length: 40 }).notNull().default("sms+push"),
  status: varchar("status", { length: 40 }).notNull().default("simulated_sent"),
  ackToken: uuid("ack_token").defaultRandom().notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const locationUpdates = pgTable("location_updates", {
  id: uuid("id").defaultRandom().primaryKey(),
  alertId: uuid("alert_id")
    .notNull()
    .references(() => sosAlerts.id, { onDelete: "cascade" }),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  accuracy: doublePrecision("accuracy"),
  source: varchar("source", { length: 80 }).notNull().default("browser_geolocation"),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appSettings = pgTable("app_settings", {
  id: varchar("id", { length: 40 }).primaryKey().default("local-user"),
  armed: boolean("armed").notNull().default(false),
  shakeEnabled: boolean("shake_enabled").notNull().default(true),
  activationMethod: varchar("activation_method", { length: 80 }).notNull().default("shake_sequence"),
  retentionDays: integer("retention_days").notNull().default(30),
  regionRecordingEnabled: boolean("region_recording_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  alertDeliveries,
  appSettings,
  locationUpdates,
  sosAlerts,
  trustedContacts,
} from "@/db/schema";

const DEFAULT_SETTINGS_ID = "local-user";
const MAX_CONTACTS = 5;
const MIN_CONTACTS_TO_ALERT = 2;

export type DeliveryWithContact = typeof alertDeliveries.$inferSelect & {
  contactName: string | null;
  contactPhone: string | null;
};

export type AlertWithDeliveries = typeof sosAlerts.$inferSelect & {
  deliveries: DeliveryWithContact[];
};

export type DashboardData = {
  settings: typeof appSettings.$inferSelect;
  contacts: Array<typeof trustedContacts.$inferSelect>;
  alerts: AlertWithDeliveries[];
};

export type DashboardPayload = ReturnType<typeof serializeDashboardData>;

function iso(value: Date | null | undefined) {
  return value ? value.toISOString() : null;
}

function normalizeText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizePhone(value: unknown) {
  return normalizeText(value).replace(/[^+\d().\-\s]/g, "").slice(0, 40);
}

function safeNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function serializeDashboardData(data: DashboardData, origin?: string) {
  return {
    settings: {
      id: data.settings.id,
      armed: data.settings.armed,
      shakeEnabled: data.settings.shakeEnabled,
      activationMethod: data.settings.activationMethod,
      retentionDays: data.settings.retentionDays,
      regionRecordingEnabled: data.settings.regionRecordingEnabled,
      createdAt: iso(data.settings.createdAt),
      updatedAt: iso(data.settings.updatedAt),
    },
    contacts: data.contacts.map((contact) => ({
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      relationship: contact.relationship,
      isActive: contact.isActive,
      createdAt: iso(contact.createdAt),
      updatedAt: iso(contact.updatedAt),
    })),
    alerts: data.alerts.map((alert) => ({
      id: alert.id,
      triggerSource: alert.triggerSource,
      status: alert.status,
      level: alert.level,
      latitude: alert.latitude,
      longitude: alert.longitude,
      accuracy: alert.accuracy,
      mapsUrl: alert.mapsUrl,
      cancelWindowSeconds: alert.cancelWindowSeconds,
      sentAt: iso(alert.sentAt),
      canceledAt: iso(alert.canceledAt),
      acknowledgedAt: iso(alert.acknowledgedAt),
      acknowledgedByContactId: alert.acknowledgedByContactId,
      notes: alert.notes,
      createdAt: iso(alert.createdAt),
      updatedAt: iso(alert.updatedAt),
      deliveries: alert.deliveries.map((delivery) => ({
        id: delivery.id,
        alertId: delivery.alertId,
        contactId: delivery.contactId,
        contactName: delivery.contactName,
        contactPhone: delivery.contactPhone,
        channel: delivery.channel,
        status: delivery.status,
        ackToken: delivery.ackToken,
        ackUrl: origin ? `${origin}/ack/${delivery.ackToken}` : `/ack/${delivery.ackToken}`,
        sentAt: iso(delivery.sentAt),
        acknowledgedAt: iso(delivery.acknowledgedAt),
        errorMessage: delivery.errorMessage,
        createdAt: iso(delivery.createdAt),
        updatedAt: iso(delivery.updatedAt),
      })),
    })),
  };
}

export async function ensureSettings() {
  const [existing] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, DEFAULT_SETTINGS_ID))
    .limit(1);

  if (existing) {
    return existing;
  }

  const [created] = await db
    .insert(appSettings)
    .values({ id: DEFAULT_SETTINGS_ID })
    .onConflictDoNothing()
    .returning();

  if (created) {
    return created;
  }

  const [settings] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, DEFAULT_SETTINGS_ID))
    .limit(1);

  if (!settings) {
    throw new Error("Unable to initialize Silent SOS+ settings.");
  }

  return settings;
}

export async function getDashboardData(): Promise<DashboardData> {
  const settings = await ensureSettings();

  const contacts = await db
    .select()
    .from(trustedContacts)
    .where(eq(trustedContacts.isActive, true))
    .orderBy(desc(trustedContacts.createdAt));

  const recentAlerts = await db
    .select()
    .from(sosAlerts)
    .orderBy(desc(sosAlerts.createdAt))
    .limit(10);

  let deliveries: DeliveryWithContact[] = [];

  if (recentAlerts.length > 0) {
    deliveries = await db
      .select({
        id: alertDeliveries.id,
        alertId: alertDeliveries.alertId,
        contactId: alertDeliveries.contactId,
        contactName: trustedContacts.name,
        contactPhone: trustedContacts.phone,
        channel: alertDeliveries.channel,
        status: alertDeliveries.status,
        ackToken: alertDeliveries.ackToken,
        sentAt: alertDeliveries.sentAt,
        acknowledgedAt: alertDeliveries.acknowledgedAt,
        errorMessage: alertDeliveries.errorMessage,
        createdAt: alertDeliveries.createdAt,
        updatedAt: alertDeliveries.updatedAt,
      })
      .from(alertDeliveries)
      .leftJoin(trustedContacts, eq(alertDeliveries.contactId, trustedContacts.id))
      .where(
        inArray(
          alertDeliveries.alertId,
          recentAlerts.map((alert) => alert.id),
        ),
      )
      .orderBy(desc(alertDeliveries.createdAt));
  }

  return {
    settings,
    contacts,
    alerts: recentAlerts.map((alert) => ({
      ...alert,
      deliveries: deliveries.filter((delivery) => delivery.alertId === alert.id),
    })),
  };
}

export async function createTrustedContact(input: {
  name?: unknown;
  phone?: unknown;
  relationship?: unknown;
}) {
  const name = normalizeText(input.name);
  const phone = normalizePhone(input.phone);
  const relationship = normalizeText(input.relationship) || "Trusted contact";

  if (name.length < 2) {
    throw new Error("Contact name must be at least 2 characters.");
  }

  if (phone.length < 7) {
    throw new Error("Enter a valid phone number for SMS delivery.");
  }

  const activeContacts = await db
    .select({ id: trustedContacts.id })
    .from(trustedContacts)
    .where(eq(trustedContacts.isActive, true));

  if (activeContacts.length >= MAX_CONTACTS) {
    throw new Error("Silent SOS+ supports up to 5 trusted contacts in the MVP.");
  }

  const [created] = await db
    .insert(trustedContacts)
    .values({ name, phone, relationship: relationship.slice(0, 80) })
    .returning();

  return created;
}

export async function deactivateTrustedContact(contactId: string) {
  await db
    .update(trustedContacts)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(trustedContacts.id, contactId));
}

export async function updateSettings(input: {
  armed?: unknown;
  shakeEnabled?: unknown;
  retentionDays?: unknown;
  regionRecordingEnabled?: unknown;
}) {
  await ensureSettings();

  const changes: Partial<typeof appSettings.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (typeof input.armed === "boolean") {
    changes.armed = input.armed;
  }

  if (typeof input.shakeEnabled === "boolean") {
    changes.shakeEnabled = input.shakeEnabled;
  }

  if (typeof input.regionRecordingEnabled === "boolean") {
    changes.regionRecordingEnabled = input.regionRecordingEnabled;
  }

  if (typeof input.retentionDays === "number" && Number.isFinite(input.retentionDays)) {
    changes.retentionDays = Math.min(365, Math.max(1, Math.round(input.retentionDays)));
  }

  const [settings] = await db
    .update(appSettings)
    .set(changes)
    .where(eq(appSettings.id, DEFAULT_SETTINGS_ID))
    .returning();

  return settings;
}

export async function triggerLevelOneAlert(input: {
  triggerSource?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  accuracy?: unknown;
}) {
  const activeContacts = await db
    .select()
    .from(trustedContacts)
    .where(eq(trustedContacts.isActive, true))
    .orderBy(desc(trustedContacts.createdAt));

  if (activeContacts.length < MIN_CONTACTS_TO_ALERT) {
    throw new Error("Add at least 2 trusted contacts before sending an SOS alert.");
  }

  const now = new Date();
  const latitude = safeNumber(input.latitude);
  const longitude = safeNumber(input.longitude);
  const accuracy = safeNumber(input.accuracy);
  const triggerSource = (normalizeText(input.triggerSource) || "manual_button").slice(0, 80);
  const mapsUrl =
    latitude !== null && longitude !== null
      ? `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`
      : null;

  const [alert] = await db
    .insert(sosAlerts)
    .values({
      triggerSource,
      status: "level_1_sent",
      level: 1,
      latitude,
      longitude,
      accuracy,
      mapsUrl,
      sentAt: now,
      notes:
        "Phase 1 web build simulates SMS/push delivery. Native Android implementation should use SmsManager and FCM/Supabase edge delivery.",
    })
    .returning();

  if (latitude !== null && longitude !== null) {
    await db.insert(locationUpdates).values({
      alertId: alert.id,
      latitude,
      longitude,
      accuracy,
      source: "browser_geolocation",
      capturedAt: now,
    });
  }

  await db.insert(alertDeliveries).values(
    activeContacts.map((contact) => ({
      alertId: alert.id,
      contactId: contact.id,
      channel: "sms+push",
      status: "simulated_sent",
      sentAt: now,
    })),
  );

  return alert;
}

export async function getAcknowledgementDetails(token: string) {
  const [detail] = await db
    .select({
      deliveryId: alertDeliveries.id,
      deliveryStatus: alertDeliveries.status,
      deliveryAcknowledgedAt: alertDeliveries.acknowledgedAt,
      ackToken: alertDeliveries.ackToken,
      contactId: trustedContacts.id,
      contactName: trustedContacts.name,
      contactPhone: trustedContacts.phone,
      alertId: sosAlerts.id,
      alertStatus: sosAlerts.status,
      alertLevel: sosAlerts.level,
      triggerSource: sosAlerts.triggerSource,
      mapsUrl: sosAlerts.mapsUrl,
      latitude: sosAlerts.latitude,
      longitude: sosAlerts.longitude,
      alertSentAt: sosAlerts.sentAt,
      alertAcknowledgedAt: sosAlerts.acknowledgedAt,
    })
    .from(alertDeliveries)
    .innerJoin(sosAlerts, eq(alertDeliveries.alertId, sosAlerts.id))
    .leftJoin(trustedContacts, eq(alertDeliveries.contactId, trustedContacts.id))
    .where(eq(alertDeliveries.ackToken, token))
    .limit(1);

  return detail ?? null;
}

export async function acknowledgeByToken(token: string) {
  const detail = await getAcknowledgementDetails(token);

  if (!detail) {
    return null;
  }

  const now = new Date();

  if (!detail.deliveryAcknowledgedAt) {
    await db
      .update(alertDeliveries)
      .set({ status: "acknowledged", acknowledgedAt: now, updatedAt: now })
      .where(eq(alertDeliveries.id, detail.deliveryId));
  }

  if (detail.alertStatus !== "acknowledged") {
    await db
      .update(sosAlerts)
      .set({
        status: "acknowledged",
        acknowledgedAt: now,
        acknowledgedByContactId: detail.contactId,
        updatedAt: now,
      })
      .where(and(eq(sosAlerts.id, detail.alertId), eq(sosAlerts.status, "level_1_sent")));
  }

  return getAcknowledgementDetails(token);
}

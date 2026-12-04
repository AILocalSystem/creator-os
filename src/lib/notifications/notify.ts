import { db } from "@/lib/db";
import type { NotificationDecision } from "@/lib/notifications/priority-rules";

export interface NotificationChannel {
  readonly name: string;
  send(notification: { title: string; body: string | null }): Promise<void>;
}

// The Notification row itself IS the in-app delivery — nothing else to do.
// Browser push / Telegram / email register here later (spec §9 of the
// re-alignment) without touching priority-rules.ts or any call site that
// produces a decision; none are implemented yet because nothing needs them.
class InAppChannel implements NotificationChannel {
  readonly name = "in_app";
  async send() {}
}

const CHANNELS: NotificationChannel[] = [new InAppChannel()];

// Idempotent by (type, entityType, entityId) — the DB's unique constraint is
// the real guarantee (spec §14 of Phase 4.5); upsert just makes re-running
// analysis update title/body/priority in place instead of erroring or
// duplicating. Channels only fire on first creation, not on updates.
export async function createNotification(decision: NotificationDecision, entity?: { type: string; id: string }, priority = 0) {
  // Prisma's compound-unique lookup type wants non-nullable strings even
  // though the columns are nullable — "" is the "no entity" sentinel here.
  const key = { type: decision.type, entityType: entity?.type ?? "", entityId: entity?.id ?? "" };
  const existing = await db.notification.findUnique({ where: { type_entityType_entityId: key } });

  const notification = await db.notification.upsert({
    where: { type_entityType_entityId: key },
    create: { ...key, title: decision.title, body: decision.body, priority },
    update: { title: decision.title, body: decision.body, priority },
  });

  if (!existing) {
    for (const channel of CHANNELS) {
      await channel.send({ title: decision.title, body: decision.body });
    }
  }
  return notification;
}

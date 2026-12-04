import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createNotification } from "./notify";

test("re-firing the same underlying event updates in place, never duplicates", async () => {
  const entityId = `test-lead-${randomUUID().slice(0, 8)}`;
  try {
    const first = await createNotification(
      { type: "service_lead", title: "Someone may need your service", body: "topic A" },
      { type: "lead", id: entityId },
      50
    );
    const second = await createNotification(
      { type: "service_lead", title: "Someone may need your service (updated)", body: "topic A" },
      { type: "lead", id: entityId },
      75
    );

    assert.equal(first.id, second.id, "same underlying event must resolve to the same row");

    const rows = await db.notification.findMany({ where: { entityType: "lead", entityId } });
    assert.equal(rows.length, 1, "no duplicate notification for the same event");
    assert.equal(rows[0].priority, 75, "the row reflects the latest priority");
  } finally {
    await db.notification.deleteMany({ where: { entityType: "lead", entityId } });
  }
});

test("different underlying events produce separate notifications", async () => {
  const tag = randomUUID().slice(0, 8);
  const idA = `test-lead-${tag}-a`;
  const idB = `test-lead-${tag}-b`;
  try {
    await createNotification({ type: "service_lead", title: "A", body: "a" }, { type: "lead", id: idA });
    await createNotification({ type: "service_lead", title: "B", body: "b" }, { type: "lead", id: idB });
    const rows = await db.notification.findMany({ where: { entityType: "lead", entityId: { in: [idA, idB] } } });
    assert.equal(rows.length, 2);
  } finally {
    await db.notification.deleteMany({ where: { entityType: "lead", entityId: { in: [idA, idB] } } });
  }
});

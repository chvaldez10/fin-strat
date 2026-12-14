import { defineTable } from "convex/server";
import { v } from "convex/values";
import { paymentKind } from "./plannerSchema";

export const activityCategoryKind = v.union(
  v.literal("expense"),
  v.literal("savings")
);
export const statementDirection = v.union(v.literal("in"), v.literal("out"));
export const canvasGroupType = v.union(
  v.literal("household"),
  v.literal("expense"),
  v.literal("subscription"),
  v.literal("savings")
);
// Canvas keys can be built-ins, canonical category IDs, or stable legacy aliases.
export const canvasGroupId = v.string();
export const activityValues = v.object({
  description: v.string(),
  date: v.string(),
  kind: v.union(paymentKind, v.literal("refund")),
  amountCents: v.number(),
  accountId: v.string(),
  destinationId: v.union(v.string(), v.null()),
  categoryId: v.union(v.string(), v.null()),
  groupItemId: v.optional(v.union(v.string(), v.null())),
  eTransfer: v.boolean(),
});
export const activityTables = {
  moneyActivityGroups: defineTable({
    ownerId: v.id("users"),
    accountId: v.string(),
    name: v.string(),
    nameKey: v.string(),
    type: canvasGroupType,
  }).index("by_ownerId_and_accountId_and_nameKey", [
    "ownerId",
    "accountId",
    "nameKey",
  ]),
  moneyActivityGroupItems: defineTable({
    ownerId: v.id("users"),
    accountId: v.string(),
    groupId: canvasGroupId,
    name: v.string(),
    nameKey: v.string(),
  }).index("by_ownerId_and_accountId_and_groupId_and_nameKey", [
    "ownerId",
    "accountId",
    "groupId",
    "nameKey",
  ]),
  moneyActivityCategories: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    kind: activityCategoryKind,
    accountId: v.optional(v.string()),
    parentId: v.optional(canvasGroupId),
    legacyCanvasId: v.optional(v.string()),
    seriesId: v.optional(v.string()),
    canvasType: v.optional(canvasGroupType),
    nameKey: v.optional(v.string()),
  })
    .index("by_ownerId_and_legacyCanvasId", ["ownerId", "legacyCanvasId"])
    .index("by_ownerId_and_accountId", ["ownerId", "accountId"])
    .index("by_ownerId_and_accountId_and_parentId_and_nameKey", [
      "ownerId",
      "accountId",
      "parentId",
      "nameKey",
    ]),
  moneyActivityMonths: defineTable({
    ownerId: v.id("users"),
    month: v.string(),
    allocations: v.record(v.string(), v.number()),
    spendingLimitCents: v.union(v.number(), v.null()),
    reviewedThrough: v.union(v.string(), v.null()),
    revision: v.number(),
  }).index("by_ownerId_and_month", ["ownerId", "month"]),
  moneyActivityEntries: defineTable({
    ownerId: v.id("users"),
    month: v.string(),
    ...activityValues.fields,
    requestId: v.string(),
    planId: v.union(v.id("moneyPlannerPayments"), v.null()),
    revision: v.number(),
  })
    .index("by_ownerId_and_month", ["ownerId", "month"])
    .index("by_ownerId_and_requestId", ["ownerId", "requestId"])
    .index("by_ownerId_and_planId", ["ownerId", "planId"]),
  moneyActivityImports: defineTable({
    ownerId: v.id("users"),
    month: v.string(),
    accountId: v.string(),
    date: v.string(),
    description: v.string(),
    amountCents: v.number(),
    direction: statementDirection,
    fingerprint: v.string(),
    sourceId: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("matched"),
      v.literal("ignored")
    ),
    entryId: v.union(v.id("moneyActivityEntries"), v.null()),
  })
    .index("by_ownerId_and_month", ["ownerId", "month"])
    .index("by_ownerId_and_fingerprint", ["ownerId", "fingerprint"])
    .index("by_ownerId_and_accountId_and_sourceId", [
      "ownerId",
      "accountId",
      "sourceId",
    ])
    .index("by_ownerId_and_entryId", ["ownerId", "entryId"]),
};

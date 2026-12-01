import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireUser } from "./permissions";
import {
  activityCategoryKind,
  activityValues,
  canvasGroupId,
  canvasGroupType,
  statementDirection,
} from "./activitySchema";
import {
  activityForPayment,
  bounded,
  canvasWriteSession,
  checkCanvasWrite,
  checkDate,
  checkMoney,
  checkMonth,
} from "./lib/planner";
import {
  activityCategories,
  activityEntries,
  activityImports,
  activityMonth,
  attachImport,
  invalidateReview,
  matchedImports,
  MAX_ACTIVITY_CATEGORIES,
  MAX_ACTIVITY_ROWS,
  ownedActivity,
  pendingImport,
  requireActivityCanvasAccount,
  requireActivityGroupType,
  validateActivity,
  validateStatementValues,
} from "./lib/activity";
import {
  DEFAULT_CATEGORIES,
  matchesScheduledActivity,
  matchesStatement,
} from "../src/features/money-flow/planner/activity";
import { canvasGroupTypes } from "../src/features/money-flow/planner/activity-group-types";

const MAX_CANVAS_GROUPS = 500;
const MAX_CANVAS_ITEMS = 2000;

function canvasName(input: string) {
  const name = input.trim().replace(/\s+/g, " ");
  if (!name || name.length > 60)
    throw new ConvexError("Enter a name up to 60 characters.");
  return { name, nameKey: name.toLowerCase() };
}

export const getCanvas = query({
  args: { accountId: v.optional(v.string()) },
  handler: async (ctx, { accountId }) => {
    const user = await requireUser(ctx);
    if (accountId) await requireActivityCanvasAccount(ctx, user._id, accountId);
    const [groups, items] = await Promise.all([
      bounded(
        ctx.db
          .query("moneyActivityGroups")
          .withIndex("by_ownerId_and_accountId_and_nameKey", (q) =>
            accountId
              ? q.eq("ownerId", user._id).eq("accountId", accountId)
              : q.eq("ownerId", user._id)
          )
          .take(MAX_CANVAS_GROUPS + 1),
        MAX_CANVAS_GROUPS,
        "canvas groups"
      ),
      bounded(
        ctx.db
          .query("moneyActivityGroupItems")
          .withIndex("by_ownerId_and_accountId_and_groupId_and_nameKey", (q) =>
            accountId
              ? q.eq("ownerId", user._id).eq("accountId", accountId)
              : q.eq("ownerId", user._id)
          )
          .take(MAX_CANVAS_ITEMS + 1),
        MAX_CANVAS_ITEMS,
        "canvas items"
      ),
    ]);
    return {
      groups: groups.map(({ _id, accountId, name, type }) => ({
        id: _id,
        accountId,
        name,
        type,
      })),
      items: items.map(({ _id, accountId, groupId, name }) => ({
        id: _id,
        accountId,
        groupId,
        name,
      })),
    };
  },
});

export const addCanvasGroup = mutation({
  args: {
    accountId: v.string(),
    name: v.string(),
    type: canvasGroupType,
    canvas: canvasWriteSession,
  },
  handler: async (ctx, { accountId, name: input, type, canvas }) => {
    const user = await requireUser(ctx);
    await checkCanvasWrite(ctx, canvas);
    const account = await requireActivityCanvasAccount(
      ctx,
      user._id,
      accountId
    );
    if (account.kind === "credit" && type === "savings")
      throw new ConvexError("Choose a bank account for a savings group.");
    const { name, nameKey } = canvasName(input);
    if (
      Object.values(canvasGroupTypes).some(
        (group) => group.name.toLowerCase() === nameKey
      )
    )
      throw new ConvexError(
        "Choose a different name from the built-in groups."
      );
    const existing = await ctx.db
      .query("moneyActivityGroups")
      .withIndex("by_ownerId_and_accountId_and_nameKey", (q) =>
        q
          .eq("ownerId", user._id)
          .eq("accountId", accountId)
          .eq("nameKey", nameKey)
      )
      .unique();
    if (existing?.type === type) return existing._id;
    if (existing)
      throw new ConvexError(
        "A group with this name already exists on the account."
      );
    const groups = await ctx.db
      .query("moneyActivityGroups")
      .withIndex("by_ownerId_and_accountId_and_nameKey", (q) =>
        q.eq("ownerId", user._id)
      )
      .take(MAX_CANVAS_GROUPS);
    if (groups.length >= MAX_CANVAS_GROUPS)
      throw new ConvexError("You have reached the canvas group limit.");
    return ctx.db.insert("moneyActivityGroups", {
      ownerId: user._id,
      accountId,
      name,
      nameKey,
      type,
    });
  },
});

export const addCanvasItem = mutation({
  args: {
    accountId: v.string(),
    groupId: canvasGroupId,
    name: v.string(),
    canvas: canvasWriteSession,
  },
  handler: async (ctx, { accountId, groupId, name: input, canvas }) => {
    const user = await requireUser(ctx);
    await checkCanvasWrite(ctx, canvas);
    const account = await requireActivityCanvasAccount(
      ctx,
      user._id,
      accountId
    );
    const type = await requireActivityGroupType(
      ctx,
      user._id,
      accountId,
      groupId
    );
    if (account.kind === "credit" && type === "savings")
      throw new ConvexError("Choose a bank account for a savings item.");
    const { name, nameKey } = canvasName(input);
    const existing = await ctx.db
      .query("moneyActivityGroupItems")
      .withIndex("by_ownerId_and_accountId_and_groupId_and_nameKey", (q) =>
        q
          .eq("ownerId", user._id)
          .eq("accountId", accountId)
          .eq("groupId", groupId)
          .eq("nameKey", nameKey)
      )
      .unique();
    if (existing) return existing._id;
    const items = await ctx.db
      .query("moneyActivityGroupItems")
      .withIndex("by_ownerId_and_accountId_and_groupId_and_nameKey", (q) =>
        q.eq("ownerId", user._id)
      )
      .take(MAX_CANVAS_ITEMS);
    if (items.length >= MAX_CANVAS_ITEMS)
      throw new ConvexError("You have reached the canvas item limit.");
    return ctx.db.insert("moneyActivityGroupItems", {
      ownerId: user._id,
      accountId,
      groupId,
      name,
      nameKey,
    });
  },
});

export const getMonth = query({
  args: { month: v.string() },
  handler: async (ctx, { month }) => {
    const user = await requireUser(ctx);
    checkMonth(month);
    const [categories, entries, imports, plan] = await Promise.all([
      activityCategories(ctx, user._id),
      activityEntries(ctx, user._id, month),
      activityImports(ctx, user._id, month),
      activityMonth(ctx, user._id, month),
    ]);
    return {
      categories,
      entries,
      plan,
      pending: imports.filter((row) => row.status === "pending"),
      matches: imports
        .filter((row) => row.status === "matched")
        .map(({ accountId, entryId }) => ({ accountId, entryId })),
    };
  },
});

async function findOrCreateCategory(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  input: { name: string; kind: "expense" | "savings" }
) {
  const name = input.name.trim();
  if (!name || name.length > 60)
    throw new ConvexError("Enter a category name up to 60 characters.");
  const categories = await activityCategories(ctx, ownerId);
  if (categories.some((row) => row.name.toLowerCase() === name.toLowerCase()))
    throw new ConvexError(
      "That category already exists. Choose it from the list."
    );
  if (categories.length >= MAX_ACTIVITY_CATEGORIES + DEFAULT_CATEGORIES.length)
    throw new ConvexError("You have reached the category limit.");
  return ctx.db.insert("moneyActivityCategories", {
    ownerId,
    name,
    kind: input.kind,
  });
}

export const saveMonth = mutation({
  args: {
    month: v.string(),
    expectedRevision: v.number(),
    canvas: canvasWriteSession,
    change: v.union(
      v.object({
        field: v.literal("allocation"),
        categoryId: v.string(),
        amountCents: v.union(v.number(), v.null()),
      }),
      v.object({
        field: v.literal("newAllocation"),
        name: v.string(),
        kind: activityCategoryKind,
        amountCents: v.union(v.number(), v.null()),
      }),
      v.object({
        field: v.literal("spendingLimit"),
        amountCents: v.union(v.number(), v.null()),
      }),
      v.object({
        field: v.literal("review"),
        date: v.union(v.string(), v.null()),
      })
    ),
  },
  handler: async (ctx, { month, change, expectedRevision, canvas }) => {
    const user = await requireUser(ctx);
    checkMonth(month);
    await checkCanvasWrite(ctx, canvas);
    const previous = await activityMonth(ctx, user._id, month);
    if ((previous?.revision ?? 0) !== expectedRevision)
      throw new ConvexError(
        "This month changed. Reopen the editor before saving."
      );
    const next = {
      allocations: { ...previous?.allocations },
      spendingLimitCents: previous?.spendingLimitCents ?? null,
      reviewedThrough: previous?.reviewedThrough ?? null,
      revision: expectedRevision + 1,
    };
    if (change.field === "allocation") {
      const categories = await activityCategories(ctx, user._id);
      if (!categories.some((row) => row.id === change.categoryId))
        throw new ConvexError("Choose an available category.");
      checkMoney(change.amountCents);
      if (change.amountCents === null)
        delete next.allocations[change.categoryId];
      else next.allocations[change.categoryId] = change.amountCents;
    } else if (change.field === "newAllocation") {
      checkMoney(change.amountCents);
      const id = await findOrCreateCategory(ctx, user._id, change);
      if (change.amountCents !== null)
        next.allocations[id] = change.amountCents;
    } else if (change.field === "spendingLimit") {
      checkMoney(change.amountCents);
      next.spendingLimitCents = change.amountCents;
    } else {
      if (change.date) {
        checkDate(change.date);
        if (change.date.slice(0, 7) !== month)
          throw new ConvexError("Choose a review date in this month.");
        const rows = await activityImports(ctx, user._id, month);
        if (
          rows.some(
            (row) => row.status === "pending" && row.date <= change.date!
          )
        )
          throw new ConvexError(
            "Review the imported transactions through that date first."
          );
      }
      next.reviewedThrough = change.date;
    }
    if (previous) await ctx.db.patch(previous._id, next);
    else
      await ctx.db.insert("moneyActivityMonths", {
        ...next,
        ownerId: user._id,
        month,
      });
    return null;
  },
});

export const saveEntry = mutation({
  args: {
    month: v.string(),
    canvas: canvasWriteSession,
    requestId: v.string(),
    id: v.union(v.id("moneyActivityEntries"), v.null()),
    expectedRevision: v.number(),
    values: activityValues,
    planId: v.union(v.id("moneyPlannerPayments"), v.null()),
    importId: v.union(v.id("moneyActivityImports"), v.null()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const ownerId = user._id;
    checkMonth(args.month);
    await checkCanvasWrite(ctx, args.canvas);
    if (!/^[a-f0-9-]{36}$/.test(args.requestId))
      throw new ConvexError("Reopen the editor before saving.");
    const old = args.id
      ? await ownedActivity(ctx, ownerId, args.id, args.expectedRevision)
      : null;
    if (old && old.month !== args.month)
      throw new ConvexError("Open the transaction's month before editing.");
    const values = {
      ...args.values,
      ...(args.values.groupItemId === undefined && old?.groupItemId
        ? { groupItemId: old.groupItemId }
        : {}),
      description: args.values.description.trim(),
    };
    await validateActivity(ctx, ownerId, args.month, values);
    if (!old) {
      const prior = await ctx.db
        .query("moneyActivityEntries")
        .withIndex("by_ownerId_and_requestId", (q) =>
          q.eq("ownerId", ownerId).eq("requestId", args.requestId)
        )
        .unique();
      if (prior) {
        if (
          prior.planId !== args.planId ||
          Object.entries(values).some(
            ([key, value]) => prior[key as keyof typeof values] !== value
          )
        )
          throw new ConvexError(
            "An earlier version was saved. Reopen it from Activity to make changes."
          );
        return prior._id;
      }
    }
    if (args.planId && args.planId !== old?.planId) {
      const planned = await ctx.db.get(args.planId);
      if (
        !planned ||
        planned.ownerId !== ownerId ||
        planned.month !== args.month ||
        planned.status !== "pending" ||
        !matchesScheduledActivity(planned, values)
      )
        throw new ConvexError(
          "Choose a transaction matching this scheduled payment."
        );
      const recorded = await activityForPayment(ctx, ownerId, args.planId);
      if (recorded)
        throw new ConvexError(
          "This scheduled payment already has a recorded transaction."
        );
    }
    const imported = args.importId
      ? await pendingImport(ctx, ownerId, args.importId)
      : null;
    if (old) {
      if (
        old.planId &&
        args.planId === old.planId &&
        (values.kind !== old.kind ||
          values.accountId !== old.accountId ||
          values.destinationId !== old.destinationId)
      )
        throw new ConvexError("Keep the linked payment's type and accounts.");
      const matches = await matchedImports(ctx, ownerId, old._id);
      if (matches.some((row) => !matchesStatement(values, row)))
        throw new ConvexError(
          "Keep the date, amount and accounts from the matched statement. Remove this entry to review its import again."
        );
      await ctx.db.patch(old._id, {
        ...values,
        planId: args.planId,
        revision: old.revision + 1,
      });
      if (imported) await attachImport(ctx, imported, values, old._id);
      return old._id;
    }
    const rows = await activityEntries(ctx, ownerId, args.month);
    if (rows.length >= MAX_ACTIVITY_ROWS)
      throw new ConvexError("This month has reached its transaction limit.");
    const id = await ctx.db.insert("moneyActivityEntries", {
      ...values,
      month: args.month,
      ownerId,
      requestId: args.requestId,
      planId: args.planId,
      revision: 0,
    });
    if (imported) await attachImport(ctx, imported, values, id);
    return id;
  },
});

export const removeEntry = mutation({
  args: {
    id: v.id("moneyActivityEntries"),
    expectedRevision: v.number(),
    canvas: canvasWriteSession,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await checkCanvasWrite(ctx, args.canvas);
    const entry = await ownedActivity(
      ctx,
      user._id,
      args.id,
      args.expectedRevision
    );
    const matches = await matchedImports(ctx, user._id, entry._id);
    await Promise.all(
      matches.map((row) =>
        ctx.db.patch(row._id, { status: "pending", entryId: null })
      )
    );
    if (matches.length)
      await invalidateReview(ctx, user._id, entry.month, entry.date);
    await ctx.db.delete(entry._id);
    return null;
  },
});

export const importRows = mutation({
  args: {
    accountId: v.string(),
    month: v.string(),
    canvas: canvasWriteSession,
    rows: v.array(
      v.object({
        date: v.string(),
        description: v.string(),
        amountCents: v.number(),
        direction: statementDirection,
        sourceId: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const ownerId = user._id;
    checkMonth(args.month);
    await checkCanvasWrite(ctx, args.canvas);
    if (!args.rows.length || args.rows.length > 500)
      throw new ConvexError("Import between 1 and 500 transactions at a time.");
    await requireActivityCanvasAccount(ctx, ownerId, args.accountId);
    const occurrences = new Map<string, number>();
    const sourceIds = new Set<string>();
    const rows = args.rows.map((input) => {
      const sourceId = input.sourceId?.trim();
      if (sourceId && (sourceId.length > 180 || sourceIds.has(sourceId)))
        throw new ConvexError(
          "Each transaction ID must be unique in the statement and at most 180 characters."
        );
      if (sourceId) sourceIds.add(sourceId);
      const row = {
        ...input,
        description: input.description.trim(),
        sourceId: sourceId || undefined,
      };
      validateStatementValues(args.month, row);
      const key = JSON.stringify([
        args.accountId,
        row.date,
        row.amountCents,
        row.direction,
        row.description.toLowerCase(),
      ]);
      const occurrence = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occurrence);
      return { ...row, fingerprint: `${key}:${occurrence}` };
    });
    const lookedUp = await Promise.all(
      rows.map(async (row) => {
        if (row.sourceId) {
          const sourceId = row.sourceId;
          const match = await ctx.db
            .query("moneyActivityImports")
            .withIndex("by_ownerId_and_accountId_and_sourceId", (q) =>
              q
                .eq("ownerId", ownerId)
                .eq("accountId", args.accountId)
                .eq("sourceId", sourceId)
            )
            .unique();
          if (match) {
            if (
              match.date !== row.date ||
              match.amountCents !== row.amountCents ||
              match.direction !== row.direction
            )
              throw new ConvexError(
                "A transaction ID was already imported with different details. Check the statement before importing it again."
              );
            return { row, existing: match };
          }
        }
        const legacy = await ctx.db
          .query("moneyActivityImports")
          .withIndex("by_ownerId_and_fingerprint", (q) =>
            q.eq("ownerId", ownerId).eq("fingerprint", row.fingerprint)
          )
          .unique();
        if (
          row.sourceId &&
          legacy?.sourceId &&
          legacy.sourceId !== row.sourceId
        )
          return {
            row: {
              ...row,
              fingerprint: JSON.stringify([
                "external",
                args.accountId,
                row.sourceId,
              ]),
            },
            existing: null,
          };
        return { row, existing: legacy };
      })
    );
    const fresh = lookedUp
      .filter(({ existing }) => !existing)
      .map(({ row }) => row);
    if (
      fresh.length &&
      (await activityImports(ctx, ownerId, args.month)).length + fresh.length >
        MAX_ACTIVITY_ROWS
    )
      throw new ConvexError("This month has reached its import limit.");
    await Promise.all(
      lookedUp.map(async ({ row, existing }) => {
        if (row.sourceId && existing && !existing.sourceId)
          await ctx.db.patch("moneyActivityImports", existing._id, {
            sourceId: row.sourceId,
          });
      })
    );
    if (!fresh.length) return { added: 0, duplicates: rows.length };
    await Promise.all(
      fresh.map((row) =>
        ctx.db.insert("moneyActivityImports", {
          ...row,
          ownerId,
          accountId: args.accountId,
          month: args.month,
          status: "pending",
          entryId: null,
        })
      )
    );
    const earliest = fresh.reduce(
      (date, row) => (row.date < date ? row.date : date),
      fresh[0].date
    );
    await invalidateReview(ctx, ownerId, args.month, earliest);
    return { added: fresh.length, duplicates: rows.length - fresh.length };
  },
});

export const reviewImport = mutation({
  args: {
    id: v.id("moneyActivityImports"),
    canvas: canvasWriteSession,
    entryId: v.union(v.id("moneyActivityEntries"), v.null()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    await checkCanvasWrite(ctx, args.canvas);
    const row = await pendingImport(ctx, user._id, args.id);
    if (!args.entryId) {
      await ctx.db.patch(row._id, { status: "ignored" });
      return null;
    }
    const entry = await ctx.db.get(args.entryId);
    if (!entry || entry.ownerId !== user._id)
      throw new ConvexError("Choose a transaction from your activity.");
    await attachImport(ctx, row, entry, entry._id);
    return null;
  },
});

import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import { api } from "./_generated/api";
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
  canvasWriteSession,
  checkCanvasWrite,
  checkDate,
  checkMoney,
  checkMonth,
  currentSeriesFor,
  monthFor,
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
  projectEntryCategory,
  requireActivityCanvasAccount,
  requireActivityGroup,
  validateActivity,
  validateStatementValues,
} from "./lib/activity";
import {
  DEFAULT_CATEGORIES,
  householdBillName,
  matchesScheduledActivity,
  matchesStatement,
} from "../src/features/money-flow/planner/activity";
import { canvasGroupTypes } from "../src/features/money-flow/planner/activity-group-types";

import {
  MAX_CANVAS_GROUPS,
  MAX_CANVAS_ITEMS,
  canvasCategories,
  categoryTreeReady,
  legacyCanvasCategories,
  legacyCanvasGroups,
  legacyCanvasItems,
  migrateCanvasCategories,
} from "./lib/canvasCategories";

export const migrateCategories = internalMutation({
  args: { ownerId: v.id("users") },
  handler: (ctx, { ownerId }) => migrateCanvasCategories(ctx, ownerId),
});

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
    const [categories, ready] = await Promise.all([
      canvasCategories(ctx, user._id, accountId),
      categoryTreeReady(ctx, user._id),
    ]);
    const legacy = ready
      ? null
      : await legacyCanvasCategories(ctx, user._id, accountId);
    const aliases = new Map<string, string>();
    for (const category of categories)
      if (category.legacyCanvasId)
        aliases.set(category._id, category.legacyCanvasId);
    const projected = new Set(aliases.values());

    return {
      groups: [
        ...(legacy?.groups ?? [])
          .filter((row) => !projected.has(row._id))
          .map(({ _id, accountId, name, type }) => ({
            id: _id,
            accountId,
            name,
            type,
          })),
        ...categories.flatMap(
          ({ _id, accountId, name, parentId, canvasType }) =>
            accountId && !parentId && canvasType
              ? [
                  {
                    id: aliases.get(_id) ?? _id,
                    accountId,
                    name,
                    type: canvasType,
                  },
                ]
              : []
        ),
      ],
      items: [
        ...(legacy?.items ?? [])
          .filter((row) => !projected.has(row._id))
          .map(({ _id, accountId, groupId, name }) => ({
            id: _id,
            accountId,
            groupId,
            name,
            seriesId: null,
          })),
        ...categories.flatMap(({ _id, accountId, name, parentId, seriesId }) =>
          accountId && parentId
            ? [
                {
                  id: aliases.get(_id) ?? _id,
                  accountId,
                  name,
                  groupId: aliases.get(parentId) ?? parentId,
                  seriesId: seriesId ?? null,
                },
              ]
            : []
        ),
      ],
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
    await checkCanvasWrite(ctx, canvas, user._id);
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
    const category = await ctx.db
      .query("moneyActivityCategories")
      .withIndex("by_ownerId_and_accountId_and_parentId_and_nameKey", (q) =>
        q
          .eq("ownerId", user._id)
          .eq("accountId", accountId)
          .eq("parentId", undefined)
          .eq("nameKey", nameKey)
      )
      .unique();
    if (category?.canvasType === type)
      return category.legacyCanvasId ?? category._id;
    if (category)
      throw new ConvexError(
        "A group with this name already exists on the account."
      );

    const [categories, ready] = await Promise.all([
      canvasCategories(ctx, user._id),
      categoryTreeReady(ctx, user._id),
    ]);
    const legacy = ready ? [] : await legacyCanvasGroups(ctx, user._id);
    const aliases = new Set(categories.map((row) => row.legacyCanvasId));
    const existing = legacy.find(
      (group) => group.accountId === accountId && group.nameKey === nameKey
    );
    if (existing?.type === type) return existing._id;
    if (existing)
      throw new ConvexError(
        "A group with this name already exists on the account."
      );
    if (
      categories.filter((row) => !row.parentId).length +
        legacy.filter((row) => !aliases.has(row._id)).length >=
      MAX_CANVAS_GROUPS
    )
      throw new ConvexError("You have reached the canvas group limit.");
    return ctx.db.insert("moneyActivityCategories", {
      ownerId: user._id,
      accountId,
      name,
      nameKey,
      kind: canvasGroupTypes[type].kind,
      canvasType: type,
    });
  },
});

const billPayment = v.object({
  amountCents: v.number(),
  frequency: v.union(
    v.literal("once"),
    v.literal("fortnightly"),
    v.literal("monthly")
  ),
  startDate: v.string(),
  month: v.string(),
});

export const addCanvasItem = mutation({
  args: {
    accountId: v.string(),
    groupId: canvasGroupId,
    name: v.string(),
    canvas: canvasWriteSession,
    payment: v.optional(billPayment),
  },
  handler: async (
    ctx,
    { accountId, groupId, name: input, canvas, payment }
  ): Promise<string> => {
    const user = await requireUser(ctx);
    await checkCanvasWrite(ctx, canvas, user._id);
    const account = await requireActivityCanvasAccount(
      ctx,
      user._id,
      accountId
    );
    const { type, parentId, canvasId } = await requireActivityGroup(
      ctx,
      user._id,
      accountId,
      groupId
    );
    if (account.kind === "credit" && type === "savings")
      throw new ConvexError("Choose a bank account for a savings item.");
    if (payment && type !== "household")
      throw new ConvexError("Choose a household bill to plan a payment.");
    const { name, nameKey } = canvasName(input);
    const category = await ctx.db
      .query("moneyActivityCategories")
      .withIndex("by_ownerId_and_accountId_and_parentId_and_nameKey", (q) =>
        q
          .eq("ownerId", user._id)
          .eq("accountId", accountId)
          .eq("parentId", parentId)
          .eq("nameKey", nameKey)
      )
      .unique();
    if (category && !payment) return category.legacyCanvasId ?? category._id;

    let id = category?._id;
    let alias = category?.legacyCanvasId;
    if (!id) {
      const [categories, ready] = await Promise.all([
        canvasCategories(ctx, user._id),
        categoryTreeReady(ctx, user._id),
      ]);
      const legacy = ready ? [] : await legacyCanvasItems(ctx, user._id);
      const aliases = new Set(categories.map((row) => row.legacyCanvasId));
      const existing = legacy.find(
        (item) =>
          item.accountId === accountId &&
          item.groupId === canvasId &&
          item.nameKey === nameKey
      );
      if (existing && !payment) return existing._id;
      if (
        !existing &&
        categories.filter((row) => row.parentId).length +
          legacy.filter((row) => !aliases.has(row._id)).length >=
          MAX_CANVAS_ITEMS
      )
        throw new ConvexError("You have reached the canvas item limit.");
      alias = existing?._id;
      id = await ctx.db.insert("moneyActivityCategories", {
        ownerId: user._id,
        accountId,
        parentId,
        name,
        nameKey,
        kind: canvasGroupTypes[type].kind,
        canvasType: type,
        legacyCanvasId: alias,
      });
    }
    if (payment) {
      const { amountCents, frequency, startDate, month } = payment;
      checkMoney(amountCents);
      if (amountCents === 0)
        throw new ConvexError("Enter a payment amount greater than zero.");
      checkDate(startDate);
      checkMonth(month);

      const [schedules, items] = await Promise.all([
        currentSeriesFor(ctx, user._id),
        canvasCategories(ctx, user._id),
      ]);
      const attached = new Set(
        items.filter((item) => item._id !== id).map((item) => item.seriesId)
      );
      const eligible = schedules.filter(
        (schedule) =>
          schedule.accountId === accountId &&
          schedule.kind === "expense" &&
          !schedule.isSubscription &&
          schedule.status !== "cancelled"
      );
      const exact = eligible.filter(
        (schedule) =>
          schedule.name.trim().replace(/\s+/g, " ").toLowerCase() === nameKey
      );
      const householdName = householdBillName(name);
      const matches = category?.seriesId
        ? schedules.filter(
            (schedule) => schedule.seriesId === category.seriesId
          )
        : exact.length || !householdName
          ? exact
          : eligible.filter(
              (schedule) =>
                !attached.has(schedule.seriesId) &&
                householdBillName(schedule.name) === householdName
            );
      const existing = matches[0];
      if (existing) {
        if (attached.has(existing.seriesId))
          throw new ConvexError(
            "This payment schedule is already attached to another bill card."
          );
        if (
          matches.length !== 1 ||
          existing.accountId !== accountId ||
          existing.kind !== "expense" ||
          existing.isSubscription ||
          existing.status !== "active" ||
          existing.amountCents !== amountCents ||
          existing.frequency !== frequency ||
          existing.startDate !== startDate
        )
          throw new ConvexError(
            "A payment schedule already exists for this bill. Edit it in Recurring."
          );
        if (category?.seriesId !== existing.seriesId)
          await ctx.db.patch(id, { seriesId: existing.seriesId });
      } else {
        const firstMonth = await monthFor(ctx, user._id, startDate.slice(0, 7));
        if (firstMonth?.closed)
          throw new ConvexError(
            "Choose a first payment date in an open month, or reopen the month."
          );
        const scheduleId = await ctx.runMutation(api.plannerSchedules.save, {
          id: null,
          expectedRevision: 0,
          month,
          effectiveFrom: startDate,
          values: {
            name,
            accountId,
            amountCents,
            frequency,
            startDate,
            kind: "expense",
            isSubscription: false,
            estimated: false,
            counterpartyId: null,
            notes: "",
            endDate: null,
            secondDay: null,
            status: "active",
          },
        });
        const schedule = await ctx.db.get(scheduleId);
        if (!schedule) throw new Error("The payment schedule was not saved.");
        await ctx.db.patch(id, { seriesId: schedule.seriesId });
      }
    }
    return alias ?? id;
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
    const reportIds = new Set<string>(
      categories.map((category) => category.id)
    );
    const categoryIds = new Set(
      entries.flatMap((entry) =>
        entry.categoryId && !reportIds.has(entry.categoryId)
          ? [entry.categoryId]
          : []
      )
    );
    const categoryById = new Map(
      await Promise.all(
        [...categoryIds].map(async (key) => {
          const id = key
            ? ctx.db.normalizeId("moneyActivityCategories", key)
            : null;
          return [key, id ? await ctx.db.get(id) : null] as const;
        })
      )
    );
    return {
      categories,
      entries: entries.map((entry) =>
        projectEntryCategory(
          entry,
          entry.categoryId ? categoryById.get(entry.categoryId) : null
        )
      ),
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
    await checkCanvasWrite(ctx, canvas, user._id);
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
    await checkCanvasWrite(ctx, args.canvas, user._id);
    if (!/^[a-f0-9-]{36}$/.test(args.requestId))
      throw new ConvexError("Reopen the editor before saving.");
    const old = args.id
      ? await ownedActivity(ctx, ownerId, args.id, args.expectedRevision)
      : null;
    if (old && old.month !== args.month)
      throw new ConvexError("Open the transaction's month before editing.");
    const oldCategoryId = old?.categoryId
      ? ctx.db.normalizeId("moneyActivityCategories", old.categoryId)
      : null;
    const previous = old
      ? projectEntryCategory(
          old,
          oldCategoryId ? await ctx.db.get(oldCategoryId) : null
        )
      : null;
    const values = {
      ...args.values,
      ...(args.values.groupItemId === undefined && previous?.groupItemId
        ? { groupItemId: previous.groupItemId }
        : {}),
      description: args.values.description.trim(),
    };
    const selectedCategory = await validateActivity(
      ctx,
      ownerId,
      args.month,
      values
    );
    const stored = selectedCategory
      ? { ...values, categoryId: selectedCategory._id, groupItemId: undefined }
      : values;
    if (!old) {
      const prior = await ctx.db
        .query("moneyActivityEntries")
        .withIndex("by_ownerId_and_requestId", (q) =>
          q.eq("ownerId", ownerId).eq("requestId", args.requestId)
        )
        .unique();
      if (prior) {
        // A retry can arrive after the category migration normalizes this row.
        const priorCategoryId = prior.categoryId
          ? ctx.db.normalizeId("moneyActivityCategories", prior.categoryId)
          : null;
        const comparable = projectEntryCategory(
          prior,
          priorCategoryId ? await ctx.db.get(priorCategoryId) : null
        );
        const submitted = selectedCategory
          ? {
              ...values,
              groupItemId:
                selectedCategory.legacyCanvasId ?? selectedCategory._id,
            }
          : values;
        if (
          prior.planId !== args.planId ||
          Object.entries(submitted).some(
            ([key, value]) =>
              comparable[key as keyof typeof submitted] !== value
          )
        )
          throw new ConvexError(
            "An earlier version was saved. Reopen it from Activity to make changes."
          );
        return prior._id;
      }
    }
    const newPlanLink = args.planId !== old?.planId;
    const itemId =
      selectedCategory?.legacyCanvasId ??
      selectedCategory?._id ??
      values.groupItemId ??
      null;
    const changedItem = itemId !== (previous?.groupItemId ?? null);
    if (args.planId && (newPlanLink || changedItem)) {
      const planned = await ctx.db.get(args.planId);
      if (
        !planned ||
        planned.ownerId !== ownerId ||
        planned.month !== args.month ||
        (newPlanLink && planned.status !== "pending") ||
        !matchesScheduledActivity(planned, values)
      )
        throw new ConvexError(
          "Choose a transaction matching this scheduled payment."
        );
      if (itemId) {
        const billSeries = selectedCategory?.seriesId;
        const wrongBill = billSeries
          ? planned.seriesId !== billSeries
          : planned.seriesId &&
            planned.kind === "expense" &&
            !planned.isSubscription &&
            planned.accountId === values.accountId &&
            (await canvasCategories(ctx, ownerId, values.accountId)).some(
              (item) => item.parentId && item.seriesId === planned.seriesId
            );
        if (wrongBill)
          throw new ConvexError("Choose a scheduled payment for this bill.");
      }
      if (newPlanLink && (await activityForPayment(ctx, ownerId, args.planId)))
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
        ...stored,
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
      ...stored,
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
    await checkCanvasWrite(ctx, args.canvas, user._id);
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
    await checkCanvasWrite(ctx, args.canvas, user._id);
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
    await checkCanvasWrite(ctx, args.canvas, user._id);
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

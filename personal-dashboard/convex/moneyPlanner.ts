import { v, ConvexError } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireUser } from "./permissions";
import {
  accountsFor,
  currentSeriesFor,
  historicalSeriesFor,
  settingsFor,
  monthFor,
  materializeMonth,
  checkMonth,
  paymentsForMonth,
  activityForPayment,
  bounded,
  MAX_MONTH_PAYMENTS,
  movedOccurrencesForMonth,
  addMonths,
} from "./lib/planner";
import { importLegacyPlan, legacyCanvasAccounts } from "./lib/plannerMigration";
import { hasLegacyCanvasCategories } from "./lib/canvasCategories";
import { schedulePayments } from "../src/features/money-flow/planner/recurrence";

export const openMonth = mutation({
  args: { month: v.string() },
  handler: async (ctx, { month }) => {
    const user = await requireUser(ctx);
    checkMonth(month);
    let settings = await settingsFor(ctx, user._id);
    if (!settings) {
      const id = await ctx.db.insert("moneyPlannerSettings", {
        ownerId: user._id,
        startMonth: month,
        scheduleRevision: 0,
        categoryMigrationCursor: (await hasLegacyCanvasCategories(
          ctx,
          user._id
        ))
          ? undefined
          : null,
      });
      settings = (await ctx.db.get(id))!;
      await importLegacyPlan(ctx, user._id);
    }
    if (!settings.canvasAccounts) {
      const canvasAccounts = await legacyCanvasAccounts(ctx, user._id);
      await ctx.db.patch(settings._id, { canvasAccounts });
      settings = { ...settings, canvasAccounts };
    }
    await materializeMonth(ctx, settings, month);
    return null;
  },
});
export const getMonth = query({
  args: { month: v.string() },
  handler: async (ctx, { month }) => {
    const user = await requireUser(ctx);
    checkMonth(month);
    const nextMonth = addMonths(month as `${number}-${number}`, 1);
    const ownerId = user._id;
    const [
      settings,
      accounts,
      schedules,
      history,
      review,
      previous,
      entries,
      nextRows,
      moved,
      paidRows,
    ] = await Promise.all([
      settingsFor(ctx, ownerId),
      accountsFor(ctx, ownerId),
      currentSeriesFor(ctx, ownerId),
      historicalSeriesFor(
        ctx,
        ownerId,
        month,
        addMonths(month as `${number}-${number}`, 13)
      ),
      monthFor(ctx, ownerId, month),
      monthFor(ctx, ownerId, addMonths(month as `${number}-${number}`, -1)),
      paymentsForMonth(ctx, ownerId, month),
      paymentsForMonth(ctx, ownerId, nextMonth),
      movedOccurrencesForMonth(ctx, ownerId, nextMonth),
      bounded(
        ctx.db
          .query("moneyPlannerPayments")
          .withIndex("by_ownerId_and_paidOn", (q) =>
            q
              .eq("ownerId", ownerId)
              .gte("paidOn", month + "-01")
              .lt("paidOn", nextMonth + "-01")
          )
          .take(MAX_MONTH_PAYMENTS + 1),
        MAX_MONTH_PAYMENTS,
        "payments marked paid this month"
      ),
    ]);
    const recorded = await Promise.all(
      paidRows.map((item) => activityForPayment(ctx, ownerId, item._id))
    );
    const forecastPaid = paidRows.filter(
      (item, index) => item.status === "paid" && !recorded[index]
    );
    const versions = [...history, ...schedules];
    const upcoming = new Map(
      versions
        .flatMap((schedule) => schedulePayments(schedule, nextMonth))
        .filter((item) => !moved.has(item.occurrenceKey))
        .map((item) => [item.occurrenceKey, item])
    );
    for (const row of nextRows) {
      if (row.status !== "pending") {
        upcoming.delete(row.occurrenceKey);
        continue;
      }
      upcoming.set(row.occurrenceKey, {
        occurrenceKey: row.occurrenceKey,
        seriesId: row.seriesId ?? row._id,
        originalDate: row.originalDate,
        values: {
          name: row.name,
          kind: row.kind,
          isSubscription: row.isSubscription,
          amountCents: row.amountCents,
          estimated: row.estimated,
          accountId: row.accountId,
          counterpartyId: row.counterpartyId,
          notes: row.notes,
          dueDate: row.dueDate,
          statementMonth: row.statementMonth,
          statementAmountCents: row.statementAmountCents,
        },
      });
    }
    const next = [...upcoming.values()]
      .sort((a, b) => a.values.dueDate.localeCompare(b.values.dueDate))
      .slice(0, 8);
    return {
      plannerCanvas: !!settings?.canvasAccounts,
      canvasAccounts: settings?.canvasAccounts ?? null,
      ready:
        !!settings?.canvasAccounts &&
        !!review &&
        (review.closed ||
          review.generatedRevision === settings.scheduleRevision),
      scheduleRevision: settings?.scheduleRevision ?? 0,
      accounts,
      schedules,
      scheduleVersions: versions,
      entries: entries.filter((item) => item.status !== "skipped"),
      forecastPaid,
      review,
      carryInCents: review?.carryInCents ?? previous?.carryOutCents ?? null,
      previousConfirmed:
        previous?.carryOutCents !== null &&
        previous?.carryOutCents !== undefined,
      next,
    };
  },
});
export const saveReview = mutation({
  args: {
    month: v.string(),
    expectedRevision: v.number(),
    carryInCents: v.union(v.number(), v.null()),
    carryOutCents: v.union(v.number(), v.null()),
    openingBalances: v.optional(v.record(v.string(), v.number())),
    closed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    checkMonth(args.month);
    for (const value of [args.carryInCents, args.carryOutCents])
      if (
        value !== null &&
        (!Number.isSafeInteger(value) || Math.abs(value) > 1_000_000_000_000)
      )
        throw new ConvexError("Enter a valid carryover amount.");
    const review = await monthFor(ctx, user._id, args.month);
    if (!review || review.revision !== args.expectedRevision)
      throw new ConvexError(
        "This month's review changed. Reopen it before saving."
      );
    if (args.openingBalances) {
      const bankIds = new Set(
        (await accountsFor(ctx, user._id))
          .filter((account) => account.kind !== "credit")
          .map((account) => account.id)
      );
      for (const [accountId, cents] of Object.entries(args.openingBalances)) {
        if (!bankIds.has(accountId))
          throw new ConvexError("Choose an available bank account.");
        if (!Number.isSafeInteger(cents) || Math.abs(cents) > 1_000_000_000_000)
          throw new ConvexError("Enter a valid opening balance.");
      }
    }
    await ctx.db.patch(review._id, {
      ...(args.openingBalances
        ? { openingBalances: args.openingBalances }
        : {}),
      carryInCents: args.carryInCents,
      carryOutCents: args.carryOutCents,
      closed: args.closed,
      revision: review.revision + 1,
    });
    return null;
  },
});

import { v, ConvexError } from "convex/values";
import { mutation } from "./_generated/server";
import { requireUser } from "./permissions";
import { scheduleValues } from "./plannerSchema";
import { schedulePurpose } from "../src/features/money-flow/planner/schedule-purpose";
import {
  checkPayment,
  checkDate,
  settingsFor,
  currentSeriesFor,
  materializeMonth,
  MAX_SERIES,
} from "./lib/planner";

export const save = mutation({
  args: {
    id: v.union(v.id("moneyPlannerSeries"), v.null()),
    expectedRevision: v.number(),
    values: scheduleValues,
    effectiveFrom: v.string(),
    month: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { purpose: storedPurpose, ...values } = args.values;
    checkDate(args.effectiveFrom);
    await checkPayment(ctx, user._id, {
      ...values,
      dueDate: values.startDate,
      statementMonth: null,
      statementAmountCents: null,
    });
    const purpose = schedulePurpose(values);
    if (!purpose)
      throw new ConvexError(
        "Use a monthly credit statement to plan a card payment."
      );
    if (storedPurpose && storedPurpose !== purpose)
      throw new ConvexError("Choose a purpose that matches the payment type.");
    if (values.endDate) {
      checkDate(values.endDate);
      if (values.endDate < values.startDate)
        throw new ConvexError("The end date must follow the start date.");
    }
    if (
      values.frequency === "twiceMonthly" &&
      (!values.secondDay ||
        !Number.isInteger(values.secondDay) ||
        values.secondDay < 1 ||
        values.secondDay > 31)
    )
      throw new ConvexError("Choose a second payment day between 1 and 31.");
    const settings = await settingsFor(ctx, user._id);
    if (!settings) throw new ConvexError("Open the monthly planner first.");
    if (
      !args.id &&
      (await currentSeriesFor(ctx, user._id)).length >= MAX_SERIES
    )
      throw new ConvexError(
        "The planner supports up to 1000 recurring schedules."
      );
    let seriesId = crypto.randomUUID();
    let legacyKey: string | null = null;
    let monthOverrides: Record<string, number | null> | undefined;
    if (args.id) {
      const old = await ctx.db.get(args.id);
      if (
        !old ||
        old.ownerId !== user._id ||
        old.effectiveTo ||
        old.revision !== args.expectedRevision
      )
        throw new ConvexError(
          "This recurring payment changed. Reopen it before saving."
        );
      if (args.effectiveFrom < old.effectiveFrom)
        throw new ConvexError(
          "Future changes cannot start before the existing schedule version."
        );
      if (
        (old.frequency !== values.frequency ||
          old.startDate !== values.startDate ||
          old.secondDay !== values.secondDay) &&
        (await ctx.db
          .query("moneyPlannerPayments")
          .withIndex("by_ownerId_and_seriesId_and_month", (q) =>
            q
              .eq("ownerId", user._id)
              .eq("seriesId", old.seriesId)
              .gte("month", args.effectiveFrom.slice(0, 7))
          )
          .filter((q) =>
            q.and(
              q.eq(q.field("status"), "pending"),
              q.eq(q.field("modified"), true),
              q.gte(q.field("dueDate"), args.effectiveFrom)
            )
          )
          .first())
      )
        throw new ConvexError(
          "This schedule has custom upcoming payments. Resolve or skip those payments before changing its timing."
        );
      seriesId = old.seriesId;
      legacyKey = old.legacyKey;
      const replacesAmounts =
        old.amountCents !== values.amountCents ||
        old.frequency !== values.frequency ||
        old.startDate !== values.startDate ||
        old.secondDay !== values.secondDay;
      monthOverrides = replacesAmounts
        ? Object.fromEntries(
            Object.entries(old.monthOverrides ?? {}).filter(
              ([key]) => key < args.effectiveFrom.slice(0, 7)
            )
          )
        : old.monthOverrides;
      await ctx.db.patch(old._id, {
        effectiveTo: args.effectiveFrom,
        purpose: undefined,
        revision: old.revision + 1,
      });
    }
    const id = await ctx.db.insert("moneyPlannerSeries", {
      ownerId: user._id,
      seriesId,
      ...values,
      effectiveFrom: args.effectiveFrom,
      effectiveTo: null,
      legacyKey,
      monthOverrides,
      revision: 0,
    });
    const updated = {
      ...settings,
      scheduleRevision: settings.scheduleRevision + 1,
    };
    await ctx.db.patch(settings._id, {
      scheduleRevision: updated.scheduleRevision,
    });
    await materializeMonth(ctx, updated, args.month);
    return id;
  },
});

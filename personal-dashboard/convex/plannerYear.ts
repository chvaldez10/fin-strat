import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireUser } from "./permissions";
import {
  accountsFor,
  addMonths,
  checkMonth,
  checkMonthlyPaymentCount,
  currentSeriesFor,
  historicalSeriesFor,
  monthFor,
  movedOccurrencesForMonth,
  paymentsForMonth,
} from "./lib/planner";
import { schedulePayments } from "../src/features/money-flow/planner/recurrence";
import { plannerTotals } from "../src/features/money-flow/planner/totals";
import type {
  FinancialAccount,
  Payment,
  Schedule,
} from "../src/features/money-flow/planner/types";

async function summarizeMonth(
  ctx: QueryCtx,
  ownerId: Id<"users">,
  month: string,
  accounts: FinancialAccount[],
  schedules: Schedule[]
) {
  const [saved, review] = await Promise.all([
    paymentsForMonth(ctx, ownerId, month),
    monthFor(ctx, ownerId, month),
  ]);
  const rows = new Map<string, Payment>();
  if (!review?.closed) {
    const generated = schedules.flatMap((schedule) =>
      schedulePayments(schedule, month)
    );
    const moved = await movedOccurrencesForMonth(ctx, ownerId, month);
    for (const item of generated) {
      if (moved.has(item.occurrenceKey)) continue;
      rows.set(item.occurrenceKey, {
        ...item.values,
        _id: item.occurrenceKey,
        seriesId: item.seriesId,
        month,
        originalDate: item.originalDate,
        status: "pending",
        paidOn: null,
        revision: 0,
        carryForward: false,
        modified: false,
      });
    }
  }
  for (const item of saved) rows.set(item.occurrenceKey, item);
  checkMonthlyPaymentCount(rows.size);
  return { month, ...plannerTotals([...rows.values()], accounts, month, null) };
}

export const getMonth = query({
  args: { month: v.string() },
  handler: async (ctx, { month }) => {
    const user = await requireUser(ctx);
    checkMonth(month);
    const [accounts, current, historical] = await Promise.all([
      accountsFor(ctx, user._id),
      currentSeriesFor(ctx, user._id),
      historicalSeriesFor(
        ctx,
        user._id,
        month,
        addMonths(month as `${number}-${number}`, 1)
      ),
    ]);
    return summarizeMonth(ctx, user._id, month, accounts, [
      ...current,
      ...historical,
    ]);
  },
});

// Retained for clients running the previous year view.
export const get = query({
  args: { year: v.number() },
  handler: async (ctx, { year }) => {
    const user = await requireUser(ctx);
    if (!Number.isInteger(year) || year < 1900 || year > 2200)
      throw new ConvexError("Choose a valid year.");
    const [accounts, current, historical] = await Promise.all([
      accountsFor(ctx, user._id),
      currentSeriesFor(ctx, user._id),
      historicalSeriesFor(ctx, user._id, `${year}-01`, `${year + 1}-01`),
    ]);
    const schedules = [...current, ...historical];
    return Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        summarizeMonth(
          ctx,
          user._id,
          `${year}-${String(index + 1).padStart(2, "0")}`,
          accounts,
          schedules
        )
      )
    );
  },
});

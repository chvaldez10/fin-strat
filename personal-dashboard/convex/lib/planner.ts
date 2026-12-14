import { ConvexError, v, type Infer } from "convex/values";
import { ownedDocument } from "./moneyFlowAccess";
import { assertWorkspaceLease } from "./workspaceLease";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { isYearMonth, addMonths } from "../../src/features/money-flow/months";
import { parseDateOnly } from "../../src/lib/date-only";
import { schedulePayments } from "../../src/features/money-flow/planner/recurrence";
import type {
  PaymentValues,
  Schedule,
} from "../../src/features/money-flow/planner/types";

export const plannerCanvasArgs = {
  documentId: v.optional(v.id("moneyFlowDocuments")),
  accountId: v.string(),
};
const canvasSession = v.object({
  ...plannerCanvasArgs,
  sessionId: v.string(),
});
export const canvasWriteSession = v.optional(canvasSession);

export async function checkCanvasWrite(
  ctx: MutationCtx,
  session: Infer<typeof canvasWriteSession>,
  ownerId: Id<"users">
) {
  if (!session) return;
  if (session.documentId) {
    const document = await ownedDocument(ctx, session.documentId);
    if (document.ownerId !== ownerId)
      throw new ConvexError("Account canvas unavailable.");
    await assertWorkspaceLease(
      ctx,
      ownerId,
      session.accountId,
      session.sessionId
    );
    return;
  }
  const account = await plannerCanvasAccount(ctx, ownerId, session.accountId);
  if (!account) throw new ConvexError("Account canvas unavailable.");
  await assertWorkspaceLease(
    ctx,
    ownerId,
    canvasAccountKey(account),
    session.sessionId
  );
}

export const MAX_SERIES = 1000,
  MAX_MONTH_PAYMENTS = 1000,
  MAX_ACCOUNTS = 50;
export function checkMonth(month: string) {
  if (!isYearMonth(month) || month < "1900-01" || month > "2200-12")
    throw new ConvexError("Choose a month between 1900 and 2200.");
}
export function checkDate(date: string) {
  if (!parseDateOnly(date)) throw new ConvexError("Choose a valid date.");
  checkMonth(date.slice(0, 7));
}
export function checkMoney(value: number | null, negative = false) {
  if (
    value !== null &&
    (!Number.isSafeInteger(value) ||
      Math.abs(value) > 1_000_000_000_000 ||
      (!negative && value < 0))
  )
    throw new ConvexError(
      "Enter a valid amount with at most two decimal places."
    );
}
export async function bounded<T>(
  rows: Promise<T[]>,
  limit: number,
  label: string
) {
  const result = await rows;
  if (result.length > limit)
    throw new ConvexError(
      `Too many ${label} to load safely. Narrow or archive older records first.`
    );
  return result;
}
export function settingsFor(ctx: QueryCtx | MutationCtx, ownerId: Id<"users">) {
  return ctx.db
    .query("moneyPlannerSettings")
    .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
    .unique();
}
export function accountsFor(ctx: QueryCtx | MutationCtx, ownerId: Id<"users">) {
  return bounded(
    ctx.db
      .query("moneyPlannerAccounts")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
      .take(MAX_ACCOUNTS + 1),
    MAX_ACCOUNTS,
    "accounts"
  );
}
export function accountFor(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  accountId: string
) {
  return ctx.db
    .query("moneyPlannerAccounts")
    .withIndex("by_ownerId_and_id", (q) =>
      q.eq("ownerId", ownerId).eq("id", accountId)
    )
    .unique();
}
/** Stable alias for layouts and leases created before planner IDs were used. */
export function canvasAccountKey(account: Doc<"moneyPlannerAccounts">) {
  return account.legacyAccountId ?? account.id;
}

export async function plannerCanvasAccount(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  accountId: string
) {
  const account =
    (await accountFor(ctx, ownerId, accountId)) ??
    (await accountsFor(ctx, ownerId)).find(
      (row) => row.legacyAccountId === accountId
    );
  return account?.kind === "credit" ? null : (account ?? null);
}

export function seriesFor(ctx: QueryCtx | MutationCtx, ownerId: Id<"users">) {
  return bounded(
    ctx.db
      .query("moneyPlannerSeries")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId))
      .take(MAX_SERIES + 1),
    MAX_SERIES,
    "recurring schedule versions"
  );
}

export function currentSeriesFor(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">
) {
  return bounded(
    ctx.db
      .query("moneyPlannerSeries")
      .withIndex("by_ownerId_and_effectiveTo", (q) =>
        q.eq("ownerId", ownerId).eq("effectiveTo", null)
      )
      .take(MAX_SERIES + 1),
    MAX_SERIES,
    "current recurring schedules"
  );
}

export function historicalSeriesFor(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  from: string,
  until: string
) {
  return bounded(
    ctx.db
      .query("moneyPlannerSeries")
      .withIndex("by_ownerId_and_effectiveTo", (q) =>
        q.eq("ownerId", ownerId).gt("effectiveTo", `${from}-01`)
      )
      .filter((q) => q.lt(q.field("effectiveFrom"), `${until}-01`))
      .take(MAX_SERIES + 1),
    MAX_SERIES,
    "schedule versions in this period"
  );
}

export function paymentsForMonth(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  month: string
) {
  return bounded(
    ctx.db
      .query("moneyPlannerPayments")
      .withIndex("by_ownerId_and_month", (q) =>
        q.eq("ownerId", ownerId).eq("month", month)
      )
      .take(MAX_MONTH_PAYMENTS + 1),
    MAX_MONTH_PAYMENTS,
    "monthly payments"
  );
}

export async function movedOccurrencesForMonth(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  month: string
) {
  const next = addMonths(month as `${number}-${number}`, 1);
  const moved = await bounded(
    ctx.db
      .query("moneyPlannerPayments")
      .withIndex("by_ownerId_and_originalDate", (q) =>
        q
          .eq("ownerId", ownerId)
          .gte("originalDate", `${month}-01`)
          .lt("originalDate", `${next}-01`)
      )
      .filter((q) =>
        q.and(q.neq(q.field("month"), month), q.neq(q.field("seriesId"), null))
      )
      .take(MAX_MONTH_PAYMENTS + 1),
    MAX_MONTH_PAYMENTS,
    "rescheduled payments originating in this month"
  );
  return new Set(moved.map((payment) => payment.occurrenceKey));
}

export function activityForPayment(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  paymentId: Id<"moneyPlannerPayments">
) {
  return ctx.db
    .query("moneyActivityEntries")
    .withIndex("by_ownerId_and_planId", (q) =>
      q.eq("ownerId", ownerId).eq("planId", paymentId)
    )
    .unique();
}

export function checkMonthlyPaymentCount(count: number) {
  if (count > MAX_MONTH_PAYMENTS)
    throw new ConvexError("This month can hold up to 1000 payments.");
}
export function monthFor(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  month: string
) {
  return ctx.db
    .query("moneyPlannerMonths")
    .withIndex("by_ownerId_and_month", (q) =>
      q.eq("ownerId", ownerId).eq("month", month)
    )
    .unique();
}
export async function checkPayment(
  ctx: QueryCtx | MutationCtx,
  ownerId: Id<"users">,
  values: PaymentValues
) {
  if (
    !values.name.trim() ||
    values.name.length > 120 ||
    values.notes.length > 2000
  )
    throw new ConvexError(
      "Enter a name (up to 120 characters) and notes up to 2000 characters."
    );
  checkDate(values.dueDate);
  checkMoney(values.amountCents);
  checkMoney(values.statementAmountCents);
  if (values.statementMonth) checkMonth(values.statementMonth);
  const [source, target] = await Promise.all([
    values.accountId === null
      ? null
      : accountFor(ctx, ownerId, values.accountId),
    values.counterpartyId === null
      ? null
      : accountFor(ctx, ownerId, values.counterpartyId),
  ]);
  if (
    (values.accountId !== null && !source) ||
    (values.counterpartyId !== null && !target)
  )
    throw new ConvexError("The selected account is unavailable.");
  if (values.isSubscription && values.kind !== "expense")
    throw new ConvexError("Subscriptions must be expenses.");
  if (values.kind !== "expense" && source?.kind === "credit")
    throw new ConvexError(
      "Choose a bank account for income, savings or repayments."
    );
  if (values.kind === "cardPayment" && target?.kind !== "credit")
    throw new ConvexError("Choose the credit account being paid.");
  if (
    values.kind === "savings" &&
    target &&
    (target.kind !== "savings" || target.id === source?.id)
  )
    throw new ConvexError(
      "Choose a different savings account as the destination."
    );
  if (
    values.kind !== "cardPayment" &&
    (values.statementMonth || values.statementAmountCents !== null)
  )
    throw new ConvexError("Statement fields belong to credit-card payments.");
  if (
    values.kind === "transfer" &&
    (!source || !target || source.id === target.id || target.kind === "credit")
  )
    throw new ConvexError("Choose two different bank accounts for a transfer.");
}
export async function ownedPayment(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  id: Id<"moneyPlannerPayments">,
  revision: number
) {
  const item = await ctx.db.get(id);
  if (!item || item.ownerId !== ownerId)
    throw new ConvexError("Payment unavailable.");
  if (item.revision !== revision)
    throw new ConvexError(
      "This payment changed in another window. Reopen it before saving."
    );
  return item;
}
export async function materializeMonth(
  ctx: MutationCtx,
  settings: Doc<"moneyPlannerSettings">,
  month: string
) {
  checkMonth(month);
  const record = await monthFor(ctx, settings.ownerId, month);
  if (record?.closed || record?.generatedRevision === settings.scheduleRevision)
    return;
  const ownerId = settings.ownerId;
  const nextMonth = addMonths(month as `${number}-${number}`, 1);
  const [current, historical, existing, moved] = await Promise.all([
    currentSeriesFor(ctx, ownerId),
    historicalSeriesFor(ctx, ownerId, month, nextMonth),
    paymentsForMonth(ctx, ownerId, month),
    movedOccurrencesForMonth(ctx, ownerId, month),
  ]);
  const schedules = [...current, ...historical];
  const generated = schedules.flatMap((schedule) =>
    schedulePayments(schedule, month)
  );
  const desired = new Map(generated.map((item) => [item.occurrenceKey, item]));
  const existingKeys = new Set(
    existing.map((payment) => payment.occurrenceKey)
  );
  const added = [...desired.values()].filter(
    (next) =>
      !existingKeys.has(next.occurrenceKey) && !moved.has(next.occurrenceKey)
  );
  const changes = await Promise.all(
    existing.map(async (old) => {
      if (!old.seriesId || old.modified || old.status !== "pending") return;
      const next = desired.get(old.occurrenceKey);
      if (
        next &&
        !Object.entries(next.values).some(
          ([key, value]) => old[key as keyof typeof next.values] !== value
        )
      )
        return;
      if (await activityForPayment(ctx, ownerId, old._id)) return;
      return { old, next };
    })
  );
  checkMonthlyPaymentCount(
    existing.length -
      changes.filter((change) => change && !change.next).length +
      added.length
  );
  await Promise.all(
    changes.map(async (change) => {
      if (!change) return;
      const { old, next } = change;
      if (!next) await ctx.db.delete("moneyPlannerPayments", old._id);
      else
        await ctx.db.patch("moneyPlannerPayments", old._id, {
          ...next.values,
          revision: old.revision + 1,
        });
    })
  );
  await Promise.all(
    added.map((next) =>
      ctx.db.insert("moneyPlannerPayments", {
        ownerId: settings.ownerId,
        ...next.values,
        occurrenceKey: next.occurrenceKey,
        seriesId: next.seriesId,
        originalDate: next.originalDate,
        month,
        status: "pending",
        paidOn: null,
        modified: false,
        carryForward: month >= settings.startMonth,
        revision: 0,
      })
    )
  );
  if (record)
    await ctx.db.patch(record._id, {
      generatedRevision: settings.scheduleRevision,
    });
  else
    await ctx.db.insert("moneyPlannerMonths", {
      ownerId: settings.ownerId,
      month,
      carryInCents: null,
      carryOutCents: null,
      closed: false,
      revision: 0,
      generatedRevision: settings.scheduleRevision,
    });
}
export function paymentShape(schedule: Schedule): PaymentValues {
  return {
    name: schedule.name,
    kind: schedule.kind,
    isSubscription: schedule.isSubscription,
    amountCents: schedule.amountCents,
    estimated: schedule.estimated,
    accountId: schedule.accountId,
    counterpartyId: schedule.counterpartyId,
    notes: schedule.notes,
    dueDate: schedule.startDate,
    statementMonth: null,
    statementAmountCents: null,
  };
}
export { addMonths };

import type { ActivityValues } from "./activity";
import type { FinancialAccount, Payment } from "./types";

type PostedEntry = ActivityValues & { _id: string; planId: string | null };
type Movement = {
  id: string;
  date: string;
  description: string;
  kind: ActivityValues["kind"];
  from: string | null;
  to: string | null;
  amount: number | null;
  status: "posted" | "paid" | "scheduled";
  estimated: boolean;
  unassigned: boolean;
};

function movement(
  values: Pick<
    Movement,
    "id" | "date" | "description" | "kind" | "amount" | "status" | "estimated"
  >,
  primary: string | null,
  destination: string | null
): Movement {
  const incoming = values.kind === "income" || values.kind === "refund";
  return {
    ...values,
    from: incoming ? null : primary,
    to: incoming ? primary : destination,
    unassigned: primary === null,
  };
}

export function monthlyForecast({
  month,
  today,
  entries,
  payments,
  paid,
  accounts,
  accountId,
  carryIn,
  openingBalances,
}: {
  month: string;
  today: string;
  entries: readonly PostedEntry[];
  payments: readonly Payment[];
  paid?: readonly Payment[];
  accounts: readonly FinancialAccount[];
  accountId: string | null;
  carryIn: number | null;
  openingBalances?: Readonly<Record<string, number>>;
}) {
  const matchedPlans = new Set(entries.map((entry) => entry.planId));
  const expected = payments.filter(
    (payment) => payment.status === "pending" && !matchedPlans.has(payment._id)
  );
  const markedPaid = (paid ?? payments).filter(
    (payment) =>
      payment.status === "paid" &&
      payment.paidOn?.slice(0, 7) === month &&
      !matchedPlans.has(payment._id)
  );
  const movements = [
    ...entries.map((entry) =>
      movement(
        {
          id: entry._id,
          date: entry.date,
          description: entry.description,
          kind: entry.kind,
          amount: entry.amountCents,
          status: "posted",
          estimated: false,
        },
        entry.accountId,
        entry.destinationId
      )
    ),
    ...[...expected, ...markedPaid].map((payment) =>
      movement(
        {
          id: payment._id,
          date:
            payment.status === "paid"
              ? (payment.paidOn ?? payment.dueDate)
              : payment.dueDate,
          description: payment.name,
          kind: payment.kind,
          amount: payment.amountCents,
          status: payment.status === "paid" ? "paid" : "scheduled",
          estimated: payment.estimated,
        },
        payment.accountId,
        payment.counterpartyId
      )
    ),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const scopedAccounts = accounts.filter((account) =>
    accountId ? account.id === accountId : account.kind === "chequing"
  );
  const scope = new Set(scopedAccounts.map((account) => account.id));
  const opening =
    scopedAccounts.length > 0 &&
    scopedAccounts.every(
      (account) => openingBalances?.[account.id] !== undefined
    )
      ? scopedAccounts.reduce(
          (sum, account) => sum + (openingBalances?.[account.id] ?? 0),
          0
        )
      : accountId
        ? null
        : carryIn;
  const inScope = (id: string | null) => id !== null && scope.has(id);
  const days = new Map<
    string,
    {
      date: string;
      rows: (Movement & { change: number | null })[];
      change: number;
      balance: number | null;
      hasIncome: boolean;
      hasOverdueIncome: boolean;
    }
  >();
  let net = 0;
  let lowest: { date: string | null; balance: number } | null =
    opening === null ? null : { date: null, balance: opening };
  const expectedPay = expected.filter(
    (payment) =>
      payment.kind === "income" &&
      payment.dueDate >= today &&
      inScope(payment.accountId)
  );
  const nextPayday = expectedPay.sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate)
  )[0]?.dueDate;
  const nextDeposits = expectedPay.filter(
    (payment) => payment.dueDate === nextPayday
  );
  const receivedByToday = today >= month + "-01";
  let receivedIncome = 0;
  let expectedIncome = 0;
  let overdueIncome = 0;
  let dueCents = 0;
  let dueUncertain = false;
  let dueEstimated = false;
  let recordedUncertain = false;
  const dueIds = new Set<string>();
  const cashPostedIds = new Set<string>();
  let spending = 0;
  let repayments = 0;
  let savings = 0;
  let postedChange = 0;
  let scheduledChange = 0;
  let unknown = 0;
  let estimated = 0;
  let unassigned = 0;

  for (const item of movements) {
    const from = inScope(item.from);
    const to = inScope(item.to);
    const amount = item.amount ?? 0;
    const countsAsSpending =
      (item.kind === "expense" || item.kind === "refund") &&
      (!accountId || from || to);
    if (countsAsSpending)
      spending += item.kind === "expense" ? amount : -amount;
    if (!accountId && item.unassigned) unassigned++;
    const scheduled = item.status === "scheduled";
    const overdue = scheduled && item.kind === "income" && item.date < today;
    const unassignedOutflow =
      !accountId && item.unassigned && item.kind !== "income";
    if (
      scheduled &&
      (!nextPayday || item.date < nextPayday) &&
      ((from && !to) || unassignedOutflow)
    ) {
      dueIds.add(item.id);
      if (item.amount === null || unassignedOutflow) dueUncertain = true;
      else dueCents += amount;
      if (item.estimated) dueEstimated = true;
    }
    if (!from && !to && !countsAsSpending) continue;

    const change = overdue
      ? 0
      : item.amount === null
        ? null
        : (to ? amount : 0) - (from ? amount : 0);
    const day = days.get(item.date) ?? {
      date: item.date,
      rows: [],
      change: 0,
      balance: null,
      hasIncome: false,
      hasOverdueIncome: false,
    };
    day.rows.push({ ...item, change });
    day.change += change ?? 0;
    day.hasIncome ||= item.kind === "income" && !overdue;
    day.hasOverdueIncome ||= overdue;
    days.set(item.date, day);

    if (item.kind === "income" && to) {
      if (overdue) overdueIncome++;
      else if (scheduled) expectedIncome += amount;
      else if (item.date <= today) receivedIncome += amount;
    }
    if (item.kind === "cardPayment" && from) repayments += amount;
    if (item.kind === "savings" && from !== to) savings += amount;
    if (item.amount === null) unknown++;
    else if (item.estimated) estimated++;
    if (scheduled) scheduledChange += change ?? 0;
    else if (item.date <= today) {
      postedChange += change ?? 0;
      if (change === null && (from || to)) recordedUncertain = true;
      if (item.status === "posted" && from !== to) cashPostedIds.add(item.id);
    }
  }

  for (const day of days.values()) {
    net += day.change;
    day.balance = opening === null ? null : opening + net;
    if (day.balance !== null && lowest && day.balance < lowest.balance)
      lowest = { date: day.date, balance: day.balance };
  }

  const recordedCash =
    opening !== null && receivedByToday && !recordedUncertain
      ? opening + postedChange
      : null;
  const cashToPlanFrom = receivedByToday ? recordedCash : opening;

  return {
    opening,
    closing: opening === null ? null : opening + net,
    lowest,
    net,
    recordedCash,
    cashPostedIds,
    receivedIncome,
    expectedIncome,
    overdueIncome,
    payday: {
      date: nextPayday,
      expectedIncomeCents: nextDeposits.some(
        (payment) => payment.amountCents === null
      )
        ? null
        : nextDeposits.reduce(
            (total, payment) => total + (payment.amountCents ?? 0),
            0
          ),
      dueCents,
      dueUncertain,
      dueEstimated,
      dueIds,
      projectedCash:
        cashToPlanFrom === null || dueUncertain
          ? null
          : cashToPlanFrom - dueCents,
    },
    spending,
    repayments,
    savings,
    postedChange,
    scheduledChange,
    unknown,
    estimated,
    unassigned,
    days: [...days.values()],
  };
}

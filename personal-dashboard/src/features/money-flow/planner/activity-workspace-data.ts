import {
  HOUSEHOLD_CATEGORY,
  SUBSCRIPTIONS_CATEGORY_ID,
  householdBillName,
  suggestedExpenseCategory,
  summarizeActivity,
} from "./activity";
import type {
  ActivityData,
  ActivityCanvasData,
  ActivityEntry,
  ActivityFilter,
  SavedCanvasGroup,
  SavedCanvasItem,
} from "./activity-data";
import {
  builtInCanvasGroupType,
  canvasGroupTypes,
} from "./activity-group-types";
import { displayDate, paymentAmount } from "../formatting";
import type { FinancialAccount, Payment } from "./types";

type HouseholdBill = {
  name: string;
  recorded: ActivityEntry[];
  scheduled: Payment[];
  paid: number;
};

function groupHouseholdBills(
  entries: readonly ActivityEntry[],
  scheduled: readonly Payment[],
  plansById: ReadonlyMap<string, Payment>
) {
  const bills = new Map<string, HouseholdBill>();
  const groupForName = (name: string) => {
    const label =
      householdBillName(name) ?? (name.trim() || "Household payment");
    const id = label.toLowerCase();
    const existing = bills.get(id);
    if (existing) return existing;
    const group: HouseholdBill = {
      name: label,
      recorded: [],
      scheduled: [],
      paid: 0,
    };
    bills.set(id, group);
    return group;
  };
  for (const entry of entries) {
    if (entry.categoryId !== HOUSEHOLD_CATEGORY.id) continue;
    const plan = entry.planId ? plansById.get(entry.planId) : undefined;
    const group = groupForName(plan?.name ?? entry.description);
    group.recorded.push(entry);
    group.paid +=
      entry.kind === "refund" ? -entry.amountCents : entry.amountCents;
  }
  for (const plan of scheduled) groupForName(plan.name).scheduled.push(plan);
  return bills;
}

type SubscriptionExpense = {
  name: string;
  accountId: string | null;
  date: string;
} & (
  | { entry: ActivityEntry; payment?: never }
  | { payment: Payment; entry?: never }
);

function subscriptionExpenseId(entry: ActivityEntry) {
  return entry.planId ? `payment:${entry.planId}` : `entry:${entry._id}`;
}

function monthlySubscriptionExpenses({
  entries,
  plansById,
  recordedPlanIds,
  accountId,
}: Readonly<{
  entries: readonly ActivityEntry[];
  plansById: ReadonlyMap<string, Payment>;
  recordedPlanIds: ReadonlySet<string | null>;
  accountId?: string;
}>) {
  const expenses = new Map<string, SubscriptionExpense>();
  const recordedIds = new Set<ActivityEntry["_id"]>();
  for (const entry of entries) {
    if (entry.kind !== "expense" && entry.kind !== "refund") continue;
    const payment = entry.planId ? plansById.get(entry.planId) : undefined;
    if (
      entry.categoryId !== SUBSCRIPTIONS_CATEGORY_ID &&
      (!payment?.isSubscription || entry.categoryId === HOUSEHOLD_CATEGORY.id)
    )
      continue;
    expenses.set(subscriptionExpenseId(entry), {
      name: payment?.name ?? entry.description,
      accountId: entry.accountId,
      date: entry.date,
      entry,
    });
    recordedIds.add(entry._id);
  }
  for (const payment of plansById.values()) {
    if (
      payment.kind !== "expense" ||
      !payment.isSubscription ||
      payment.status === "skipped" ||
      recordedPlanIds.has(payment._id) ||
      (accountId && payment.accountId !== accountId)
    )
      continue;
    expenses.set(`payment:${payment._id}`, {
      name: payment.name,
      accountId: payment.accountId,
      date: payment.dueDate,
      payment,
    });
  }
  return { expenses, recordedIds };
}

export function deriveActivityWorkspace(
  data: ActivityData,
  accounts: FinancialAccount[],
  plans: Payment[],
  account?: FinancialAccount,
  canvas?: ActivityCanvasData
) {
  const accountId = account?.id;
  const plansById = new Map(plans.map((plan) => [plan._id, plan]));
  const billsBySeries = new Map<string, SavedCanvasItem>();
  for (const item of canvas?.items ?? []) {
    if (item.seriesId) billsBySeries.set(item.seriesId, item);
  }
  function scheduledBill(plan?: Payment) {
    if (!plan?.seriesId || plan.kind !== "expense" || plan.isSubscription)
      return;
    const bill = billsBySeries.get(plan.seriesId);
    return bill?.accountId === plan.accountId ? bill : undefined;
  }
  const entries = accountId
    ? data.entries.filter(
        (entry) =>
          entry.accountId === accountId || entry.destinationId === accountId
      )
    : data.entries;
  const activity = {
    ...data,
    entries: entries.map((entry) => {
      if (
        entry.categoryId ||
        (entry.kind !== "expense" && entry.kind !== "refund")
      )
        return entry;
      const plan = entry.planId ? plansById.get(entry.planId) : undefined;
      const categoryId = scheduledBill(plan)
        ? HOUSEHOLD_CATEGORY.id
        : suggestedExpenseCategory(
            plan?.name ?? entry.description,
            plan?.isSubscription
          );
      return categoryId ? { ...entry, categoryId } : entry;
    }),
    pending: accountId
      ? data.pending.filter((row) => row.accountId === accountId)
      : data.pending,
  };
  const recordedPlanIds = new Set<string | null>(
    data.entries.map((entry) => entry.planId)
  );
  const allScheduled = plans.filter(
    (plan) => plan.status === "pending" && !recordedPlanIds.has(plan._id)
  );
  const scheduled = accountId
    ? allScheduled.filter(
        (plan) =>
          plan.accountId === accountId || plan.counterpartyId === accountId
      )
    : allScheduled;

  const totals = summarizeActivity(
    activity.entries,
    data.categories,
    data.plan?.allocations ?? {},
    accountId ? null : (data.plan?.spendingLimitCents ?? null)
  );
  const canvasGroups = new Map<string, SavedCanvasGroup>(
    (canvas?.groups ?? []).map((group) => [group.id, group])
  );
  const incomeSources = new Map<
    string,
    { name: string; records: ActivityEntry[]; amount: number }
  >();
  const canvasItems = new Map<
    SavedCanvasItem["id"],
    {
      item: SavedCanvasItem;
      records: ActivityEntry[];
      scheduled: Payment[];
      amount: number;
    }
  >();
  const itemsByGroup = new Map<string, SavedCanvasItem["id"][]>();
  const groupAmounts = new Map<string, number>();
  const householdItemsByName = new Map<string, SavedCanvasItem["id"]>();
  const householdKey = (account: string | null, description: string) =>
    JSON.stringify([
      account,
      (householdBillName(description) ?? description).trim().toLowerCase(),
    ]);
  for (const item of canvas?.items ?? []) {
    canvasItems.set(item.id, { item, records: [], scheduled: [], amount: 0 });
    const ids = itemsByGroup.get(item.groupId);
    if (ids) ids.push(item.id);
    else itemsByGroup.set(item.groupId, [item.id]);
    if (item.groupId === "household")
      householdItemsByName.set(
        householdKey(item.accountId, item.name),
        item.id
      );
  }
  const canvasEntries = activity.entries.filter((entry) => {
    let itemId = entry.groupItemId;
    if (!itemId && entry.categoryId === HOUSEHOLD_CATEGORY.id) {
      const plan = entry.planId ? plansById.get(entry.planId) : undefined;
      const description = plan?.name ?? entry.description;
      itemId =
        scheduledBill(plan)?.id ??
        householdItemsByName.get(householdKey(entry.accountId, description));
    }
    const group = itemId ? canvasItems.get(itemId) : undefined;
    if (!group) return true;
    group.records.push(entry);
    const amount =
      entry.kind === "refund" ? -entry.amountCents : entry.amountCents;
    group.amount += amount;
    const id = group.item.groupId;
    groupAmounts.set(id, (groupAmounts.get(id) ?? 0) + amount);
    return false;
  });
  const implicitTotals =
    canvasEntries.length === activity.entries.length
      ? totals
      : summarizeActivity(canvasEntries, data.categories, {}, null);
  const subscriptions = monthlySubscriptionExpenses({
    entries: canvasEntries,
    plansById,
    recordedPlanIds,
    accountId,
  });
  const categoryEntries = subscriptions.recordedIds.size
    ? canvasEntries.filter((entry) => !subscriptions.recordedIds.has(entry._id))
    : canvasEntries;
  const categoryBuckets =
    categoryEntries === canvasEntries
      ? implicitTotals.buckets
      : summarizeActivity(categoryEntries, data.categories, {}, null).buckets;
  const scheduledExpenses = new Map<string | null, Payment[]>();
  for (const plan of scheduled) {
    if (plan.kind !== "expense") continue;
    const bill = scheduledBill(plan);
    if (bill) {
      canvasItems.get(bill.id)?.scheduled.push(plan);
      if (bill.groupId !== "household") continue;
    }
    const categoryId = bill
      ? HOUSEHOLD_CATEGORY.id
      : suggestedExpenseCategory(plan.name, plan.isSubscription);
    const group = scheduledExpenses.get(categoryId);
    if (group) group.push(plan);
    else scheduledExpenses.set(categoryId, [plan]);
  }
  const householdScheduled = scheduledExpenses.get(HOUSEHOLD_CATEGORY.id) ?? [];
  const implicitHouseholdScheduled = householdScheduled.filter((plan) => {
    if (scheduledBill(plan)) return false;
    const id = householdItemsByName.get(
      householdKey(plan.accountId, plan.name)
    );
    const item = id ? canvasItems.get(id) : undefined;
    if (!item) return true;
    item.scheduled.push(plan);
    return false;
  });
  const householdPaid =
    implicitTotals.buckets.find((bucket) => bucket.id === HOUSEHOLD_CATEGORY.id)
      ?.actual ?? 0;
  const paidByCard = new Map<string, number>();
  const scheduledByCard = new Map<string, Payment[]>();
  let moneyOut = 0;
  let transfersSent = 0;
  let transfersReceived = 0;
  for (const entry of activity.entries) {
    if (entry.kind === "income") {
      const id = entry.description.trim().toLowerCase();
      const existing = incomeSources.get(id);
      if (existing) {
        existing.records.push(entry);
        existing.amount += entry.amountCents;
      } else {
        incomeSources.set(id, {
          name: entry.description,
          records: [entry],
          amount: entry.amountCents,
        });
      }
    }
    if (entry.kind === "cardPayment" && entry.destinationId) {
      paidByCard.set(
        entry.destinationId,
        (paidByCard.get(entry.destinationId) ?? 0) + entry.amountCents
      );
    }
    if (entry.kind === "transfer") {
      if (accountId && entry.destinationId === accountId)
        transfersReceived += entry.amountCents;
      else transfersSent += entry.amountCents;
    }
    if (
      entry.accountId !== accountId ||
      entry.kind === "income" ||
      entry.kind === "refund"
    )
      continue;
    moneyOut += entry.amountCents;
  }
  for (const payment of scheduled) {
    if (payment.kind !== "cardPayment" || !payment.counterpartyId) continue;
    const group = scheduledByCard.get(payment.counterpartyId);
    if (group) group.push(payment);
    else scheduledByCard.set(payment.counterpartyId, [payment]);
  }

  const cardPayments = accounts
    .filter(
      (card) =>
        card.kind === "credit" &&
        (!accountId ||
          card.id === accountId ||
          paidByCard.has(card.id) ||
          scheduledByCard.has(card.id))
    )
    .map((card) => ({
      account: card,
      paid: paidByCard.get(card.id) ?? 0,
      planned: scheduledByCard.get(card.id) ?? [],
    }));

  return {
    activity,
    scheduled,
    allScheduled,
    scheduledExpenses,
    totals,
    canvasEntries,
    categoryEntries,
    categoryBuckets,
    implicitTotals,
    canvasGroups,
    canvasItems,
    scheduledBill,
    itemsByGroup,
    groupAmounts,
    incomeSources,
    household: {
      paid: householdPaid + (groupAmounts.get("household") ?? 0),
      scheduled: householdScheduled,
      bills: groupHouseholdBills(
        canvasEntries,
        implicitHouseholdScheduled,
        plansById
      ),
    },
    subscriptions: subscriptions.expenses,
    accountNames: new Map(accounts.map(({ id, name }) => [id, name])),
    expenses: {
      spent:
        implicitTotals.spent -
        householdPaid +
        (groupAmounts.get("expenses") ?? 0),
      scheduled: Array.from(scheduledExpenses)
        .filter(([categoryId]) => categoryId !== HOUSEHOLD_CATEGORY.id)
        .flatMap(([, payments]) => payments),
    },
    moneyOut,
    transfersSent,
    transfersReceived,
    cardPayments,
    cardPaymentsTotal: [...paidByCard.values()].reduce(
      (sum, amount) => sum + amount,
      0
    ),
  };
}

export type ActivityWorkspaceData = ReturnType<typeof deriveActivityWorkspace>;

export function activityListRecords(
  workspace: ActivityWorkspaceData,
  filter?: ActivityFilter
) {
  const { activity, scheduled, scheduledExpenses, household, expenses } =
    workspace;
  if (filter?.incomeSource !== undefined) {
    const source = workspace.incomeSources.get(filter.incomeSource);
    return {
      activity: { ...activity, entries: source?.records ?? [] },
      scheduled: [],
      title: source?.name,
    };
  }
  if (filter?.canvasItemId) {
    const item = workspace.canvasItems.get(filter.canvasItemId);
    return {
      activity: { ...activity, entries: item?.records ?? [] },
      scheduled: item?.scheduled ?? [],
      title: item?.item.name,
    };
  }
  if (filter?.canvasGroupId) {
    const id = filter.canvasGroupId;
    const group = workspace.canvasGroups.get(id);
    const items = workspace.itemsByGroup.get(id) ?? [];
    const records = items.flatMap(
      (itemId) => workspace.canvasItems.get(itemId)?.records ?? []
    );
    const type = builtInCanvasGroupType(id);
    const defaultCategory = type && canvasGroupTypes[type].categoryId;
    const entries = [
      ...records,
      ...workspace.canvasEntries.filter((entry) => {
        if (id === "expenses")
          return entry.categoryId !== HOUSEHOLD_CATEGORY.id;
        if (id === "savings") return entry.kind === "savings";
        return id === "household" && entry.categoryId === defaultCategory;
      }),
    ];
    return {
      activity: { ...activity, entries },
      scheduled:
        id === "expenses"
          ? expenses.scheduled
          : id === "household"
            ? household.scheduled
            : items.flatMap(
                (itemId) => workspace.canvasItems.get(itemId)?.scheduled ?? []
              ),
      title: group?.name,
    };
  }
  if (filter?.subscriptionId !== undefined) {
    const expense = workspace.subscriptions.get(filter.subscriptionId);
    return {
      activity: { ...activity, entries: expense?.entry ? [expense.entry] : [] },
      scheduled:
        expense?.payment?.status === "pending" ? [expense.payment] : [],
      title: expense?.name,
      notice:
        expense?.payment?.status === "paid"
          ? `Marked paid in the planner · ${displayDate(expense.date)} · ${paymentAmount(expense.payment.amountCents)}`
          : undefined,
    };
  }
  if (filter?.billId !== undefined) {
    const bill = household.bills.get(filter.billId);
    return {
      activity: { ...activity, entries: bill?.recorded ?? [] },
      scheduled: bill?.scheduled ?? [],
      title: bill?.name,
    };
  }
  if (filter?.type === "expenses") {
    return {
      activity: {
        ...activity,
        entries: activity.entries.filter(
          (entry) => entry.categoryId !== HOUSEHOLD_CATEGORY.id
        ),
      },
      scheduled: expenses.scheduled,
    };
  }
  if (filter?.type === "spending" && filter.categoryId !== undefined)
    return {
      activity: { ...activity, entries: workspace.categoryEntries },
      scheduled: scheduledExpenses.get(filter.categoryId) ?? [],
    };
  return { activity, scheduled };
}

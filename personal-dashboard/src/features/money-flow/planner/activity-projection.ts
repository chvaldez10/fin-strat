import type {
  CanvasPositions,
  CanvasProjection,
  MoneyCanvasNode,
  PlannerEdge,
} from "../canvas-types";
import { formatMoney } from "../calculations";
import { displayDate } from "../formatting";
import { HOUSEHOLD_CATEGORY, SUBSCRIPTIONS_CATEGORY_ID } from "./activity";
import type { ActivityFilter, SavedCanvasItem } from "./activity-data";
import {
  builtInCanvasGroupType,
  canvasGroupTypes,
} from "./activity-group-types";
import type { ActivityWorkspaceData } from "./activity-workspace-data";
import { activityAccountName } from "./activity-canvas-account";
import type { FinancialAccount, Payment } from "./types";

export const activityGroups = {
  household: {
    label: HOUSEHOLD_CATEGORY.name,
    filter: { type: "spending", categoryId: HOUSEHOLD_CATEGORY.id },
    amountCaption: "Paid this month",
  },
  expenses: {
    label: "Expenses",
    filter: { type: "expenses" },
    amountCaption: "Spent this month",
  },
  savings: {
    label: "Savings",
    filter: { type: "savings" },
    amountCaption: "Contributed this month",
  },
} as const;

type BuiltInActivityGroup = keyof typeof activityGroups;
export type ActivityGroup = SavedCanvasItem["groupId"];
export type ActivityCanvasView = "overview" | ActivityGroup;

export function describeActivityGroup(
  workspace: ActivityWorkspaceData,
  id: ActivityCanvasView
) {
  if (id === "overview") return undefined;
  const builtIn = builtInCanvasGroupType(id);
  if (builtIn) {
    const group = activityGroups[id as BuiltInActivityGroup];
    return {
      ...group,
      type: builtIn,
      filter: { ...group.filter, canvasGroupId: id },
    };
  }
  const group = workspace.canvasGroups.get(id);
  if (!group) return undefined;
  const savings = group.type === "savings";
  return {
    label: group.name,
    type: group.type,
    filter: {
      type: savings ? "savings" : "spending",
      canvasGroupId: id,
    } satisfies ActivityFilter,
    amountCaption: savings ? "Contributed this month" : "Paid this month",
  };
}

type ActivityFlowItem = {
  id: string;
  incoming?: boolean;
  data: MoneyCanvasNode["data"];
} & (
  | {
      filter: ActivityFilter;
      group?: never;
      initialView?: "scheduled";
    }
  | {
      group: ActivityGroup;
      filter?: never;
      initialView?: never;
    }
);

function scheduledAmount(plans: readonly Payment[]) {
  if (!plans.length) return undefined;
  const known = plans.filter((payment) => payment.amountCents !== null);
  if (!known.length) return "Scheduled amount unknown";
  const amount = known.reduce(
    (sum, payment) => sum + (payment.amountCents ?? 0),
    0
  );
  return [
    `${known.some((payment) => payment.estimated) ? "Estimated" : "Scheduled"} ${formatMoney(amount)}`,
    known.length < plans.length ? "plus unknown amounts" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function activityGroupAmount(
  view: ActivityGroup,
  { implicitTotals, household, expenses, groupAmounts }: ActivityWorkspaceData
) {
  if (view === "household") return household.paid;
  if (view === "expenses") return expenses.spent;
  const amount = groupAmounts.get(view) ?? 0;
  return view === "savings" ? implicitTotals.saved + amount : amount;
}

function plannedCharges(plans: readonly Payment[]) {
  const amount = scheduledAmount(plans);
  if (!amount) return undefined;
  const label = plans.length === 1 ? plans[0].name : `${plans.length} charges`;
  return `${amount} · ${label}`;
}

function subscriptionFlowItems(
  { subscriptions, accountNames }: ActivityWorkspaceData,
  account?: FinancialAccount
): ActivityFlowItem[] {
  const ordered = Array.from(subscriptions).sort(
    ([, a], [, b]) =>
      a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
  return ordered.map(([id, { name, date, accountId, entry, payment }]) => {
    const payingAccount = accountId
      ? accountNames.get(accountId)
      : "Account not assigned";
    const amountCaption = entry
      ? entry.kind === "refund"
        ? "Refund recorded"
        : "Recorded"
      : payment.status === "paid"
        ? "Marked paid in planner"
        : payment.estimated
          ? "Scheduled estimate"
          : "Scheduled";
    return {
      id: `subscription-${encodeURIComponent(id)}`,
      filter: {
        type: "spending",
        subscriptionId: id,
      },
      initialView: payment?.status === "pending" ? "scheduled" : undefined,
      data: {
        kind: "expense",
        caption: `Subscription · ${displayDate(date)}`,
        label: name,
        monthlyAmountCents: entry
          ? entry.kind === "refund"
            ? -entry.amountCents
            : entry.amountCents
          : (payment.amountCents ?? undefined),
        amountCaption,
        note: account ? undefined : payingAccount,
      },
    };
  });
}

function activityGroupItems(
  workspace: ActivityWorkspaceData,
  view: "expenses" | "savings",
  account?: FinancialAccount
): ActivityFlowItem[] {
  const { categoryBuckets, categoryEntries, scheduledExpenses } = workspace;
  const savings = view === "savings";
  const type = savings ? "savings" : "spending";
  const kind = savings ? "savings" : "expense";
  const amountCaption = savings ? "Contributed" : "Spent this month";
  const items = savings ? [] : subscriptionFlowItems(workspace, account);
  const categories = new Set(categoryBuckets.map((bucket) => bucket.id));
  for (const bucket of categoryBuckets) {
    if (
      bucket.kind !== kind ||
      bucket.id === HOUSEHOLD_CATEGORY.id ||
      bucket.id === SUBSCRIPTIONS_CATEGORY_ID
    )
      continue;
    const scheduled = savings ? undefined : scheduledExpenses.get(bucket.id);
    if (!bucket.hasActivity && !scheduled?.length) continue;
    items.push({
      id: `budget-${bucket.id}`,
      filter: { type, categoryId: bucket.id },
      initialView: bucket.hasActivity ? undefined : "scheduled",
      data: {
        kind: savings ? "account" : "expense",
        label: bucket.name,
        caption: savings ? "Savings" : "Category",
        monthlyAmountCents: bucket.actual,
        amountCaption,
        note: scheduled && plannedCharges(scheduled),
      },
    });
  }

  const entries = categoryEntries.filter(
    (entry) =>
      (entry.kind === kind || (!savings && entry.kind === "refund")) &&
      !categories.has(entry.categoryId ?? "")
  );
  const scheduled = savings ? undefined : scheduledExpenses.get(null);
  if (entries.length || scheduled?.length) {
    items.push({
      id: `overview-uncategorized-${type}`,
      filter: { type, categoryId: null },
      initialView: entries.length ? undefined : "scheduled",
      data: {
        kind: savings ? "account" : "expense",
        label: savings ? "Uncategorized savings" : "Uncategorized expenses",
        monthlyAmountCents: entries.reduce(
          (sum, entry) =>
            sum +
            (entry.kind === "refund" ? -entry.amountCents : entry.amountCents),
          0
        ),
        amountCaption,
        note: scheduled && plannedCharges(scheduled),
      },
    });
  }
  return items;
}

function householdFlowItems({
  household,
}: ActivityWorkspaceData): ActivityFlowItem[] {
  return Array.from(household.bills, ([billId, bill]) => ({
    id: `household-bill-${encodeURIComponent(billId)}`,
    filter: { ...activityGroups.household.filter, billId },
    initialView: bill.recorded.length ? undefined : "scheduled",
    data: {
      kind: "expense",
      caption: "Household bill",
      label: bill.name,
      monthlyAmountCents: bill.paid,
      amountCaption: "Paid this month",
      note: scheduledAmount(bill.scheduled),
    },
  }));
}

export function activityFlowItems(
  workspace: ActivityWorkspaceData,
  view: ActivityCanvasView,
  account?: FinancialAccount
): ActivityFlowItem[] {
  if (view !== "overview") {
    const group = describeActivityGroup(workspace, view);
    if (!group) return [];
    const items =
      view === "household"
        ? householdFlowItems(workspace)
        : view === "expenses"
          ? activityGroupItems(workspace, "expenses", account)
          : view === "savings"
            ? activityGroupItems(workspace, "savings")
            : [];
    for (const id of workspace.itemsByGroup.get(view) ?? []) {
      const item = workspace.canvasItems.get(id);
      if (!item) continue;
      items.push({
        id: `canvas-item-${id}`,
        filter: { ...group.filter, canvasItemId: id },
        initialView:
          item.scheduled.length && !item.records.length
            ? "scheduled"
            : undefined,
        data: {
          kind: group.type === "savings" ? "account" : "expense",
          label: item.item.name,
          caption: account
            ? canvasGroupTypes[group.type].name
            : (workspace.accountNames.get(item.item.accountId) ??
              canvasGroupTypes[group.type].name),
          monthlyAmountCents: item.records.length ? item.amount : undefined,
          amountCaption: group.amountCaption,
          note:
            scheduledAmount(item.scheduled) ??
            (item.records.length ? undefined : "No payments yet"),
        },
      });
    }
    return items;
  }
  const {
    totals,
    cardPayments,
    transfersSent,
    transfersReceived,
    household,
    expenses,
  } = workspace;
  const items: ActivityFlowItem[] = [];
  for (const [incomeSource, income] of workspace.incomeSources) {
    items.push({
      id: `income-source-${encodeURIComponent(incomeSource)}`,
      incoming: true,
      filter: { type: "income", incomeSource },
      data: {
        kind: "income",
        label: income.name,
        monthlyAmountCents: income.amount,
        amountCaption: "Recorded this month",
      },
    });
  }
  if (account?.kind !== "credit" && !workspace.incomeSources.size)
    items.push({
      id: "recorded-income",
      incoming: true,
      filter: { type: "income" },
      data: {
        kind: "income",
        label: "Income received",
        monthlyAmountCents: totals.income,
        amountCaption: "Recorded this month",
      },
    });

  for (const group of ["household", "expenses", "savings"] as const) {
    const savings = group === "savings";
    if (savings && account?.kind === "credit") continue;
    if (
      group === "household" &&
      account?.kind === "credit" &&
      !household.bills.size &&
      !workspace.itemsByGroup.has("household")
    )
      continue;
    const scheduled =
      group === "household" ? household.scheduled : expenses.scheduled;
    const { label, amountCaption } = activityGroups[group];
    items.push({
      id: `overview-${group}`,
      group,
      data: {
        kind: savings ? "account" : "expense",
        caption: "Open group",
        label,
        monthlyAmountCents: activityGroupAmount(group, workspace),
        amountCaption,
        note: savings ? undefined : scheduledAmount(scheduled),
      },
    });
  }
  for (const group of workspace.canvasGroups.values()) {
    const definition = describeActivityGroup(workspace, group.id);
    if (!definition) continue;
    items.push({
      id: `canvas-group-${group.id}`,
      group: group.id,
      data: {
        kind: group.type === "savings" ? "account" : "expense",
        caption: canvasGroupTypes[group.type].name,
        label: group.name,
        monthlyAmountCents: activityGroupAmount(group.id, workspace),
        amountCaption: definition.amountCaption,
      },
    });
  }

  for (const { account: card, paid, planned } of cardPayments) {
    const incoming = account?.kind === "credit";
    items.push({
      id: incoming
        ? `card-payment-received-${card.id}`
        : `card-payment-${card.id}`,
      incoming,
      filter: { type: "cardPayment", accountId: card.id },
      data: {
        kind: incoming ? "income" : "expense",
        variant: incoming ? undefined : "credit-card",
        label: incoming ? "Payments received" : card.name,
        caption: "Credit card payments",
        monthlyAmountCents: paid,
        amountCaption: incoming ? "Received this month" : "Paid this month",
        note: scheduledAmount(planned),
      },
    });
  }

  for (const [incoming, amount] of [
    [false, transfersSent],
    [true, transfersReceived],
  ] as const) {
    if (!amount) continue;
    items.push({
      id: incoming ? "overview-transfers-in" : "overview-transfers",
      incoming,
      filter: {
        type: "transfer",
        accountId: account?.id,
        direction: account ? (incoming ? "in" : "out") : undefined,
      },
      data: {
        kind: incoming ? "income" : "account",
        label: account
          ? incoming
            ? "Transfers received"
            : "Transfers sent"
          : "Bank transfers",
        monthlyAmountCents: amount,
        amountCaption: "Moved this month",
      },
    });
  }
  return items;
}

type CanvasPoint = CanvasPositions[string];

function occupiedSlots() {
  const width = 220;
  const height = 147;
  const columns = new Map<number, Map<number, CanvasPoint[]>>();
  return {
    add(point: CanvasPoint) {
      const x = Math.floor(point.x / width);
      const y = Math.floor(point.y / height);
      let column = columns.get(x);
      if (!column) {
        column = new Map();
        columns.set(x, column);
      }
      const cell = column.get(y);
      if (cell) cell.push(point);
      else column.set(y, [point]);
    },
    overlaps(point: CanvasPoint) {
      for (
        let x = Math.floor((point.x - width) / width);
        x <= Math.floor((point.x + width) / width);
        x++
      ) {
        const column = columns.get(x);
        if (!column) continue;
        for (
          let y = Math.floor((point.y - height) / height);
          y <= Math.floor((point.y + height) / height);
          y++
        ) {
          if (
            column
              .get(y)
              ?.some(
                (other) =>
                  Math.abs(other.x - point.x) < width &&
                  Math.abs(other.y - point.y) < height
              )
          )
            return true;
        }
      }
      return false;
    },
  };
}

export function projectActivityCanvas(
  workspace: ActivityWorkspaceData,
  view: ActivityCanvasView,
  account: FinancialAccount | undefined,
  items: readonly ActivityFlowItem[],
  positions: CanvasPositions
): CanvasProjection {
  const group = describeActivityGroup(workspace, view);
  const center = group ? `${view}-center` : "center";
  const inbound = items.filter((item) => item.incoming);
  const outbound = items.filter((item) => !item.incoming);
  const centerPosition = positions[center] ?? {
    x: 270,
    y: 40 + Math.min(2, (outbound.length - 1) / 2) * 164,
  };
  const nodes: MoneyCanvasNode[] = [
    {
      id: center,
      type: "chequing",
      position: centerPosition,
      data: {
        kind: "chequing",
        compact: true,
        variant:
          !group && account?.kind === "credit" ? "credit-card" : undefined,
        caption: group
          ? activityAccountName(account)
          : account?.kind === "credit"
            ? "Credit card"
            : account
              ? "Bank account"
              : "Monthly activity",
        label: group?.label ?? activityAccountName(account),
        note:
          group && view !== "overview"
            ? `${formatMoney(activityGroupAmount(view, workspace))} ${group.amountCaption.toLowerCase()}`
            : account?.balanceUpdatedAt != null
              ? `${formatMoney(account.balanceCents)} ${account.kind === "credit" ? "recorded amount owed" : "recorded balance"}`
              : undefined,
      },
    },
  ];
  const edges: PlannerEdge[] = [];
  const occupied = occupiedSlots();
  occupied.add(centerPosition);
  for (const { id } of items) {
    if (positions[id]) occupied.add(positions[id]);
  }

  for (const [group, incoming] of [
    [inbound, true],
    [outbound, false],
  ] as const) {
    let slot = 0;
    for (const item of group) {
      let position = positions[item.id];
      if (!position) {
        do {
          const row = slot++;
          position = incoming
            ? {
                x: centerPosition.x - 250 - Math.floor(row / 5) * 260,
                y: centerPosition.y + (row % 5) * 164,
              }
            : {
                x: centerPosition.x + 270 + Math.floor(row / 5) * 260,
                y: 40 + (row % 5) * 164,
              };
        } while (occupied.overlaps(position));
        occupied.add(position);
      }
      nodes.push({
        id: item.id,
        type: item.data.kind,
        position,
        data: { ...item.data, compact: true },
        ariaLabel: item.group
          ? `Open ${item.data.label} canvas`
          : item.data.label,
      });
      edges.push({
        id: `edge-${item.id}`,
        source: item.incoming ? item.id : center,
        target: item.incoming ? center : item.id,
        type: "planner",
        data: {
          amount: item.data.monthlyAmountCents ?? 0,
          kind: item.data.kind,
          hideLabel: true,
          showMotion: false,
        },
        selectable: false,
        focusable: false,
        deletable: false,
        reconnectable: false,
      });
    }
  }
  return { nodes, edges };
}

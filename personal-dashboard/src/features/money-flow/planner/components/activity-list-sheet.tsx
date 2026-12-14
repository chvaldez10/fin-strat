"use client";

import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { formatMoney } from "../../calculations";
import {
  ACTIVITY_LABELS,
  categoryKind,
  HOUSEHOLD_CATEGORY,
  uncategorizedExpenses,
  type ActivityKind,
} from "../activity";
import type {
  ActivityData,
  ActivityEntry,
  ActivityFilter,
  ImportedActivity,
} from "../activity-data";
import type { FinancialAccount, Payment } from "../types";
import { ActivityDeleteButton } from "./activity-delete-confirmation";
import { ActivitySelect } from "./activity-select";
import { FormError, PlannerSheet, usePlannerAction } from "./planner-form";
import { localToday } from "../../formatting";
import type { ActivityListView } from "./activity-panels";
import { useCanvasWriteContext } from "./planner-write-context";

function matchesFilter(kind: ActivityKind, type: ActivityFilter["type"]) {
  if (type === "spending" || type === "expenses")
    return kind === "expense" || kind === "refund";
  if (type === "outflow") return kind !== "income" && kind !== "refund";
  return !type || type === kind;
}

function matchesAccount(
  account: string,
  source: string | null,
  destination: string | null,
  direction?: ActivityFilter["direction"]
) {
  if (account === "all") return true;
  if (direction === "in") return destination === account;
  if (direction === "out") return source === account;
  return source === account || destination === account;
}
const tabs = [
  { id: "recorded", title: "Recorded" },
  { id: "review", title: "Needs review" },
  { id: "scheduled", title: "Scheduled" },
] as const;

function ReviewCoverage({
  month,
  plan,
}: Readonly<{ month: string; plan: ActivityData["plan"] }>) {
  const [date, setDate] = useState(plan?.reviewedThrough ?? "");
  const action = usePlannerAction();
  const save = useMutation(api.plannerActivity.saveMonth);
  const canvas = useCanvasWriteContext();
  return (
    <form
      className="space-y-2 rounded-xl border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const today = localToday();
        void action.run(() => {
          if (date > today)
            throw new Error("Choose a date that has already passed.");
          return save({
            month,
            change: { field: "review", date: date || null },
            expectedRevision: plan?.revision ?? 0,
            canvas: canvas?.identity,
          });
        });
      }}
    >
      <p className="text-sm font-medium">Reviewed through</p>
      <p className="text-xs text-muted-foreground">
        Set this after checking bank and card activity through that date.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker
          value={date}
          onValueChange={setDate}
          aria-label="Reviewed through"
          min={`${month}-01`}
          max={localToday()}
          clearable
          disabled={action.busy}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={action.busy}
        >
          {action.busy ? "Saving…" : "Save review date"}
        </Button>
      </div>
      <FormError message={action.error} />
    </form>
  );
}

export function ActivityListSheet({
  month,
  data,
  accounts,
  scopeAccountId,
  scheduled,
  initialView,
  active,
  filter,
  title: titleOverride,
  logLabel,
  header,
  notice,
  canLog,
  onlyView = false,
  onClose,
  onEdit,
  onDelete,
  onRecord,
  onEditScheduled,
  onDeleteScheduled,
  onReview,
  onImport,
  onLog,
}: Readonly<{
  month: string;
  data: ActivityData;
  accounts: FinancialAccount[];
  scopeAccountId?: string;
  scheduled: Payment[];
  initialView: ActivityListView;
  active: boolean;
  filter?: ActivityFilter;
  title?: string;
  logLabel?: string;
  header?: ReactNode;
  notice?: string;
  canLog: boolean;
  onlyView?: boolean;
  onClose: () => void;
  onEdit: (entry: ActivityEntry) => void;
  onDelete: (entry: ActivityEntry) => void;
  onRecord: (payment: Payment) => void;
  onEditScheduled?: (payment: Payment) => void;
  onDeleteScheduled: (payment: Payment) => void;
  onReview: (row: ImportedActivity) => void;
  onImport: () => void;
  onLog: () => void;
}>) {
  const [view, setView] = useState(initialView);
  const [account, setAccount] = useState(filter?.accountId ?? "all");
  const [limit, setLimit] = useState(30);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollOffset = useRef(0);
  const returnTo = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!active || !scrollRef.current || !returnTo.current) return;
    const control = returnTo.current;
    returnTo.current = null;
    scrollRef.current.scrollTop = scrollOffset.current;
    if (control.isConnected) control.focus({ preventScroll: true });
  }, [active]);
  const openDetail = (open: () => void) => {
    const focused = document.activeElement;
    returnTo.current = focused instanceof HTMLElement ? focused : null;
    scrollOffset.current = scrollRef.current?.scrollTop ?? 0;
    open();
  };
  const resetList = () => {
    setLimit(30);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const accountNames = useMemo(
    () => new Map(accounts.map((row) => [row.id, row.name])),
    [accounts]
  );
  const categoryNames = useMemo(
    () => new Map(data.categories.map((item) => [item.id, item.name])),
    [data.categories]
  );
  const categoryId = filter?.categoryId;
  const direction = filter?.type === "outflow" ? "out" : filter?.direction;
  const entries = useMemo(
    () =>
      data.entries
        .filter(
          (entry) =>
            matchesFilter(entry.kind, filter?.type) &&
            (categoryId === undefined ||
              (categoryId === null
                ? !categoryNames.has(entry.categoryId ?? "")
                : categoryId === entry.categoryId)) &&
            matchesAccount(
              account,
              entry.accountId,
              entry.destinationId,
              direction
            )
        )
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) || b._creationTime - a._creationTime
        ),
    [data.entries, filter?.type, account, categoryId, categoryNames, direction]
  );
  const pending = useMemo(
    () =>
      data.pending
        .filter((row) => account === "all" || row.accountId === account)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [data.pending, account]
  );
  const plans = useMemo(
    () =>
      scheduled
        .filter(
          (row) =>
            matchesFilter(row.kind, filter?.type) &&
            matchesAccount(
              account,
              row.accountId,
              row.counterpartyId,
              direction
            )
        )
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [scheduled, filter?.type, account, direction]
  );
  const uncategorized = uncategorizedExpenses(entries, data.categories);
  const category = data.categories.find((row) => row.id === filter?.categoryId);
  const labels = {
    income: "Income received",
    savings: "Savings activity",
    spending: "Spending activity",
    expenses: "Expenses",
    transfer:
      direction === "in"
        ? "Transfers received"
        : direction === "out"
          ? "Transfers sent"
          : "Bank transfers",
    cardPayment: "Credit card payments",
    outflow: "Money out",
  };
  const accountName = filter?.accountId
    ? accountNames.get(filter.accountId)
    : undefined;
  const title =
    titleOverride ??
    category?.name ??
    (categoryId === null
      ? filter?.type === "savings"
        ? "Uncategorized savings"
        : "Uncategorized expenses"
      : filter?.type === "outflow" || filter?.type === "transfer"
        ? labels[filter.type]
        : (accountName ??
          (filter?.type ? labels[filter.type] : "Monthly activity")));
  const rowCount = {
    recorded: entries.length,
    review: pending.length + uncategorized.length,
    scheduled: plans.length,
  }[view];
  const rowClass =
    "flex w-full min-w-0 items-start justify-between gap-3 rounded-lg border p-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring";
  const household = categoryId === HOUSEHOLD_CATEGORY.id;
  const visibleTabs = tabs.filter(
    (tab) =>
      (!filter?.type && categoryId === undefined) ||
      tab.id === "recorded" ||
      (tab.id === "scheduled" &&
        (filter?.type === "cardPayment" ||
          filter?.type === "expenses" ||
          filter?.type === "spending"))
  );
  const action =
    view === "review"
      ? { label: "Import CSV", open: onImport }
      : !filter?.subscriptionId && (view === "recorded" || household)
        ? {
            label:
              logLabel ??
              (filter?.type === "cardPayment"
                ? "Log card payment"
                : household
                  ? "Log bill"
                  : "Log activity"),
            open: onLog,
          }
        : undefined;
  return (
    <PlannerSheet
      title={title}
      description={[month, scopeAccountId && accountNames.get(scopeAccountId)]
        .filter(Boolean)
        .join(" · ")}
      onClose={onClose}
      active={active}
      scrollRef={scrollRef}
      toolbar={
        <div className="shrink-0 space-y-3 border-b border-border px-5 py-3">
          {header}
          {!onlyView && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <fieldset className="min-w-0">
                <legend className="sr-only">Transaction views</legend>
                <div className="flex flex-wrap gap-1">
                  {visibleTabs.map((tab) => (
                    <Button
                      key={tab.id}
                      size="sm"
                      variant={view === tab.id ? "secondary" : "ghost"}
                      aria-pressed={view === tab.id}
                      onClick={() => {
                        if (view === tab.id) return;
                        setView(tab.id);
                        resetList();
                      }}
                    >
                      {tab.title}
                      {tab.id === "review" &&
                      pending.length + uncategorized.length > 0
                        ? " (" + (pending.length + uncategorized.length) + ")"
                        : ""}
                      {tab.id === "scheduled" && plans.length
                        ? ` (${plans.length})`
                        : ""}
                    </Button>
                  ))}
                </div>
              </fieldset>
              {action && (
                <Button
                  size="sm"
                  onClick={() => openDetail(action.open)}
                  disabled={!canLog}
                >
                  {action.label}
                </Button>
              )}
            </div>
          )}
          {!onlyView && !filter?.accountId && !scopeAccountId && (
            <ActivitySelect
              label="Account"
              value={account}
              options={[{ id: "all", name: "All accounts" }, ...accounts]}
              onChange={(value) => {
                setAccount(value);
                resetList();
              }}
            />
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {notice && (
          <output className="block text-sm text-muted-foreground">
            {notice}
          </output>
        )}
        {view === "recorded" && (
          <>
            {entries.length === 0 && !notice && (
              <p className="text-sm text-muted-foreground">
                No recorded transactions here yet.
              </p>
            )}
            <ul className="space-y-2">
              {entries.slice(0, limit).map((row) => (
                <li
                  key={row._id}
                  className="flex items-start gap-1 rounded-lg border p-1"
                >
                  <button
                    type="button"
                    className={`${rowClass} border-0`}
                    onClick={() => openDetail(() => onEdit(row))}
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-medium">
                        {row.description}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {row.date} · {accountNames.get(row.accountId)}
                        {row.destinationId
                          ? ` → ${accountNames.get(row.destinationId)}`
                          : ""}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {row.kind === "expense" &&
                        row.categoryId === HOUSEHOLD_CATEGORY.id
                          ? "Household bill"
                          : ACTIVITY_LABELS[row.kind]}
                        {row.eTransfer ? " · e-transfer" : ""}
                      </span>
                      {categoryKind(row.kind) && (
                        <span className="mt-1 inline-block max-w-full break-words rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                          {categoryNames.get(row.categoryId ?? "") ??
                            "Choose category"}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-sm font-medium tabular-nums">
                      {formatMoney(row.amountCents)}
                    </span>
                  </button>
                  <ActivityDeleteButton
                    label={`Delete ${row.description}`}
                    onClick={() => openDetail(() => onDelete(row))}
                  >
                    Delete
                  </ActivityDeleteButton>
                </li>
              ))}
            </ul>
          </>
        )}
        {view === "review" && (
          <>
            <ReviewCoverage
              key={data.plan?.reviewedThrough ?? "unreviewed"}
              month={month}
              plan={data.plan}
            />
            {!pending.length && (
              <p className="text-sm text-muted-foreground">
                No imported transactions waiting for review.
              </p>
            )}
            <ul className="space-y-2">
              {pending.slice(0, limit).map((row) => (
                <li key={row._id}>
                  <button
                    type="button"
                    className={rowClass}
                    onClick={() => openDetail(() => onReview(row))}
                  >
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-medium">
                        {row.description}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {row.date} · {accountNames.get(row.accountId)} ·{" "}
                        {row.direction === "out" ? "Money out" : "Money in"}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-medium tabular-nums">
                      {formatMoney(row.amountCents)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {uncategorized.length > 0 && (
              <>
                <h3 className="text-sm font-medium">Uncategorized expenses</h3>
                <ul className="space-y-2">
                  {uncategorized
                    .slice(0, Math.max(0, limit - pending.length))
                    .map((row) => (
                      <li key={row._id}>
                        <button
                          type="button"
                          className={rowClass}
                          onClick={() => openDetail(() => onEdit(row))}
                        >
                          <span className="min-w-0">
                            <span className="block break-words text-sm font-medium">
                              {row.description}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {row.date} · {accountNames.get(row.accountId)} ·
                              Choose category
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-medium tabular-nums">
                            {formatMoney(row.amountCents)}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </>
        )}
        {view === "scheduled" && (
          <>
            {!plans.length && (
              <p className="text-sm text-muted-foreground">
                No scheduled items to record this month.
              </p>
            )}
            <ul className="space-y-2">
              {plans.slice(0, limit).map((row) => (
                <li
                  key={row._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">
                      {row.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.dueDate} ·{" "}
                      {accountNames.get(row.accountId ?? "") ??
                        "Choose account"}{" "}
                      ·{" "}
                      {row.amountCents === null
                        ? "Amount unknown"
                        : formatMoney(row.amountCents)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onEditScheduled && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openDetail(() => onEditScheduled(row))}
                      >
                        Edit scheduled
                      </Button>
                    )}
                    <ActivityDeleteButton
                      label={`Delete scheduled ${row.name}`}
                      onClick={() => openDetail(() => onDeleteScheduled(row))}
                    >
                      Delete
                    </ActivityDeleteButton>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!canLog}
                      onClick={() => openDetail(() => onRecord(row))}
                    >
                      Log transaction
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {rowCount > limit && (
          <Button
            variant="outline"
            onClick={() => setLimit((value) => value + 30)}
          >
            Show more ({rowCount - limit})
          </Button>
        )}
      </div>
    </PlannerSheet>
  );
}

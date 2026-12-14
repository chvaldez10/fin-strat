import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatMoney } from "../../calculations";
import { displayDate } from "../../formatting";
import { cn } from "@/lib/utils";
import type { monthlyForecast } from "../monthly-forecast";
import type { ActivityFilter } from "../activity-data";
import { uncategorizedExpenses } from "../activity";
import type { ActivityWorkspaceData } from "../activity-workspace-data";
import type { FinancialAccount } from "../types";

export function ActivitySummary({
  workspace,
  account,
  canLog,
  canLogIncome,
  hasAccounts,
  forecast,
  onCashCheck,
  onLogExpense,
  onLogIncome,
  onLogSavings,
  onActivity,
  onReview,
  onImport,
  onScheduled,
  onPlan,
  onAccount,
  onUpdateAccount,
}: Readonly<{
  workspace: ActivityWorkspaceData;
  account?: FinancialAccount;
  canLog: boolean;
  canLogIncome: boolean;
  hasAccounts: boolean;
  forecast?: ReturnType<typeof monthlyForecast>;
  onCashCheck: (view: "scheduled" | "recorded") => void;
  onLogExpense: () => void;
  onLogIncome: () => void;
  onLogSavings: () => void;
  onActivity: (filter?: ActivityFilter) => void;
  onReview: () => void;
  onImport: () => void;
  onScheduled: () => void;
  onPlan: () => void;
  onAccount: () => void;
  onUpdateAccount: () => void;
}>) {
  const { totals, moneyOut, activity, cardPaymentsTotal } = workspace;
  const credit = account?.kind === "credit";
  const stats: { label: string; amount: number; filter: ActivityFilter }[] = [
    {
      label: "Total spent",
      amount: totals.spent,
      filter: { type: "spending" },
    },
    {
      label: credit ? "Payments received" : "Card payments",
      amount: cardPaymentsTotal,
      filter: { type: "cardPayment" },
    },
    account && !credit
      ? {
          label: "Money out",
          amount: moneyOut,
          filter: { type: "outflow", accountId: account.id },
        }
      : {
          label: "Income received",
          amount: totals.income,
          filter: { type: "income" },
        },
  ];
  const reviewedThrough = activity.plan?.reviewedThrough;
  const reviewCount =
    activity.pending.length +
    uncategorizedExpenses(activity.entries, activity.categories).length;
  const metrics = forecast && [
    {
      label: "Spent so far",
      value: formatMoney(totals.spent),
      detail: "Recorded spending",
      open: () => onActivity({ type: "spending" }),
    },
    {
      label: forecast.payday.date ? "Due before payday" : "Due this month",
      value:
        (forecast.payday.dueEstimated ? "≈ " : "") +
        formatMoney(forecast.payday.dueCents),
      detail: forecast.payday.dueUncertain
        ? "Payments need details"
        : forecast.payday.date
          ? "Before " + displayDate(forecast.payday.date)
          : "Through month-end",
      open: () => onCashCheck("scheduled"),
    },
    {
      label: "Recorded cash",
      value:
        forecast.recordedCash === null
          ? "Unknown"
          : formatMoney(forecast.recordedCash),
      detail:
        forecast.payday.projectedCash === null
          ? forecast.opening === null
            ? "Set opening cash"
            : "Forecast incomplete"
          : "After due payments " +
            (forecast.payday.dueEstimated ? "≈ " : "") +
            formatMoney(forecast.payday.projectedCash),
      alert: (forecast.payday.projectedCash ?? 0) < 0,
      open: () => onCashCheck("recorded"),
    },
    {
      label: "Needs review",
      value: String(reviewCount),
      detail: reviewedThrough
        ? "Reviewed through " + displayDate(reviewedThrough)
        : "Review date unset",
      open: onReview,
    },
  ];
  return (
    <section
      className="shrink-0 border-b border-border bg-background"
      aria-label="Monthly activity"
    >
      {metrics ? (
        <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-4">
          {metrics.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.open}
              className="min-w-0 bg-background px-3 py-2.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5"
            >
              <span className="block text-xs text-muted-foreground">
                {item.label}
              </span>
              <span
                className={cn(
                  "block break-words text-lg font-semibold tabular-nums sm:text-2xl",
                  item.alert && "text-destructive"
                )}
              >
                {item.value}
              </span>
              <span
                className={cn(
                  "block text-xs text-muted-foreground",
                  item.alert && "text-destructive"
                )}
              >
                {item.detail}
              </span>
            </button>
          ))}
        </div>
      ) : (
        hasAccounts && (
          <div
            className={`grid divide-x divide-border border-b ${credit ? "grid-cols-2" : "grid-cols-3"}`}
          >
            {stats
              .filter(({ label }) => !credit || label !== "Income received")
              .map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onActivity(item.filter)}
                  className="min-w-0 px-3 py-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-6"
                >
                  <span className="block text-xs text-muted-foreground">
                    {item.label}
                  </span>
                  <span className="block wrap-anywhere text-lg font-semibold tabular-nums sm:text-2xl">
                    {formatMoney(item.amount)}
                  </span>
                </button>
              ))}
          </div>
        )
      )}
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 sm:px-6">
        {hasAccounts ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost">
                Activity tools <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem disabled={!canLog} onSelect={onLogExpense}>
                Log expense
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canLog} onSelect={onImport}>
                Import statement
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onAccount}>
                Add account
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onActivity()}>
                All transactions
              </DropdownMenuItem>
              {!forecast && (
                <DropdownMenuItem onSelect={onReview}>
                  Review imports
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={!canLogIncome} onSelect={onLogIncome}>
                Log income
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!canLogIncome}
                onSelect={onLogSavings}
              >
                Log savings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onScheduled}>
                Upcoming payments
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onPlan}>
                Monthly amounts
              </DropdownMenuItem>
              {account && (
                <DropdownMenuItem onSelect={onUpdateAccount}>
                  Update account balance
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button size="sm" onClick={onAccount}>
            <Plus aria-hidden="true" /> Add account
          </Button>
        )}
        {!forecast && activity.pending.length > 0 && (
          <Button size="sm" variant="secondary" onClick={onReview}>
            Review {activity.pending.length}{" "}
            {activity.pending.length === 1 ? "import" : "imports"}
          </Button>
        )}
      </div>
    </section>
  );
}

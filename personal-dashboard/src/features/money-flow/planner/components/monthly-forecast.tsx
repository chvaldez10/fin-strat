"use client";

import { useMemo, useState } from "react";
import { useQueries } from "convex/react";
import { api } from "@convex/_generated/api";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { formatMoney } from "../../calculations";
import { displayDate, localToday } from "../../formatting";
import { ACTIVITY_LABELS } from "../activity";
import type { ActivityData } from "../activity-data";
import { monthlyForecast } from "../monthly-forecast";
import type { PlannerData } from "../use-planner";

export function MonthlyForecast({
  month,
  data,
}: Readonly<{ month: string; data: PlannerData }>) {
  const [account, setAccount] = useState("combined");
  const requests = useMemo(
    () => ({
      activity: { query: api.plannerActivity.getMonth, args: { month } },
    }),
    [month]
  );
  const activity = useQueries(requests).activity as
    ActivityData | Error | undefined;
  const bankAccounts = data.accounts.filter((item) => item.kind !== "credit");
  const accountId =
    bankAccounts.find((item) => item.id === account)?.id ?? null;
  const forecast = monthlyForecast({
    month,
    today: localToday(),
    entries: activity && !(activity instanceof Error) ? activity.entries : [],
    payments: data.entries,
    paid: data.forecastPaid,
    accounts: data.accounts,
    accountId,
    carryIn: data.carryInCents,
    openingBalances: data.review?.openingBalances,
  });
  const provisional =
    !activity ||
    activity instanceof Error ||
    forecast.estimated > 0 ||
    forecast.unknown > 0 ||
    forecast.unassigned > 0 ||
    forecast.overdueIncome > 0;
  const stats = [
    { label: "Opening cash", amount: forecast.opening },
    { label: "Received income", amount: forecast.receivedIncome },
    { label: "Expected income", amount: forecast.expectedIncome },
    { label: "Spending", amount: forecast.spending },
    { label: "Card repayments", amount: forecast.repayments },
    { label: "Savings contributions", amount: forecast.savings },
    {
      label:
        forecast.closing === null
          ? "Projected change"
          : "Projected month-end cash",
      amount: forecast.closing ?? forecast.net,
    },
  ];

  return (
    <section aria-labelledby="forecast-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="forecast-heading" className="text-lg font-semibold">
          Monthly forecast
        </h2>
        <Select value={accountId ?? "combined"} onValueChange={setAccount}>
          <SelectTrigger
            aria-label="Forecast account"
            className="w-auto min-w-44"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="combined">Combined chequing</SelectItem>
            {bankAccounts.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4 xl:grid-cols-7">
        {stats.map(({ label, amount }) => (
          <div key={label} className="min-w-0 bg-card p-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd
              className={cn(
                "mt-1 break-words text-xl font-semibold tabular-nums",
                amount !== null && amount < 0 && "text-destructive"
              )}
            >
              {amount === null ? "Unknown" : formatMoney(amount)}
            </dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1 text-xs text-muted-foreground">
        {activity === undefined && (
          <output className="block">Loading posted activity…</output>
        )}
        {activity instanceof Error && (
          <output className="block">
            Posted activity could not load. The forecast uses scheduled
            payments.
          </output>
        )}
        {(forecast.unknown > 0 ||
          forecast.estimated > 0 ||
          forecast.unassigned > 0) && (
          <p>
            Provisional forecast. {forecast.unknown} unknown amounts,{" "}
            {forecast.estimated} estimates, and {forecast.unassigned} payments
            without an account. Running balances use known and estimated amounts
            from assigned accounts.
          </p>
        )}
        {forecast.overdueIncome > 0 && (
          <p>Income past its expected date is waiting for confirmation.</p>
        )}
        <p>
          Spending includes purchases and refunds. Cash moves out of chequing
          when the credit card is repaid.
        </p>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <header className="space-y-2 border-b border-border p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">Payday timeline</h3>
            {forecast.lowest && (
              <p
                className={cn(
                  "text-sm",
                  forecast.lowest.balance < 0 && "font-medium text-destructive"
                )}
              >
                {provisional ? "Estimated low" : "Lowest projected balance"}{" "}
                {formatMoney(forecast.lowest.balance)}{" "}
                {forecast.lowest.date
                  ? "on " + displayDate(forecast.lowest.date)
                  : "at month start"}
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Recorded cash change {formatMoney(forecast.postedChange)} · Still
            expected {formatMoney(forecast.scheduledChange)}
          </p>
          {forecast.opening === null && (
            <p className="text-xs text-muted-foreground">
              Confirm the opening cash in the month review to see running
              balances.
            </p>
          )}
        </header>
        {forecast.days.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            No dated activity for this forecast.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {forecast.days.map((day) => (
              <li key={day.date}>
                <details>
                  <summary className="cursor-pointer px-4 py-3 text-sm focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="ml-2 inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                      <time dateTime={day.date} className="font-medium">
                        {displayDate(day.date)}
                      </time>
                      {day.hasOverdueIncome && (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs">
                          Income past due
                        </span>
                      )}
                      {day.hasIncome && (
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs">
                          Income
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        {day.rows.length}{" "}
                        {day.rows.length === 1 ? "item" : "items"}
                      </span>
                      <span className="tabular-nums">
                        {formatMoney(day.change)} change
                      </span>
                      {day.balance !== null && (
                        <span
                          className={cn(
                            "font-medium tabular-nums",
                            day.balance < 0 && "text-destructive"
                          )}
                        >
                          {formatMoney(day.balance)} after activity
                        </span>
                      )}
                    </span>
                  </summary>
                  <ul className="space-y-2 border-t border-border bg-muted/25 p-4">
                    {day.rows.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap justify-between gap-x-4 text-sm"
                      >
                        <div>
                          <span className="font-medium">
                            {item.description}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {ACTIVITY_LABELS[item.kind]} ·{" "}
                            {item.status === "posted"
                              ? "Posted"
                              : item.status === "paid"
                                ? "Marked paid"
                                : "Scheduled"}
                          </span>
                        </div>
                        <span className="tabular-nums">
                          {item.amount === null
                            ? "Unknown"
                            : (item.estimated ? "≈ " : "") +
                              formatMoney(item.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

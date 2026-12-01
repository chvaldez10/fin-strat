"use client";
import { useMemo } from "react";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { formatMoney } from "../../calculations";
import { formatYearMonth } from "../../months";

export function YearView({ year }: Readonly<{ year: number }>) {
  const queries = useMemo(
    () =>
      Object.fromEntries(
        Array.from({ length: 12 }, (_, index) => {
          const month = `${year}-${String(index + 1).padStart(2, "0")}`;
          return [month, { query: api.plannerYear.getMonth, args: { month } }];
        })
      ),
    [year]
  );
  type YearMonthSummary = FunctionReturnType<typeof api.plannerYear.getMonth>;
  const results = useQueries(queries);
  const months = Object.keys(queries);
  const needsLegacy = months.every((month) => results[month] instanceof Error);
  const legacyRequest = useMemo(() => {
    const request: Parameters<typeof useQueries>[0] = {};
    if (needsLegacy)
      request.year = { query: api.plannerYear.get, args: { year } };
    return request;
  }, [needsLegacy, year]);
  const legacy = useQueries(legacyRequest).year as
    YearMonthSummary[] | Error | undefined;
  return (
    <section className="overflow-hidden rounded-2xl border border-border">
      <div className="p-5">
        <h2 className="font-semibold">{year} at a glance</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Monthly allocations and recurring plans. Use the Monthly plan for
          individual scheduled amounts and cash carryover. Unknown amounts are
          not treated as confirmed zeroes.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[650px] text-sm">
          <caption className="sr-only">
            Optional yearly allocation overview
          </caption>
          <thead className="bg-muted/30">
            <tr>
              {[
                "Month",
                "Income",
                "Expenses / cards",
                "Savings",
                "Remaining salary",
              ].map((label) => (
                <th
                  key={label}
                  className="px-5 py-3 text-left text-xs font-medium"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {months.map((month, index) => {
              const row = needsLegacy
                ? Array.isArray(legacy)
                  ? legacy[index]
                  : legacy
                : (results[month] as YearMonthSummary | Error | undefined);
              return (
                <tr key={month}>
                  <th scope="row" className="px-5 py-3 text-left font-medium">
                    {formatYearMonth(month as `${number}-${number}`)}
                  </th>
                  {!row || row instanceof Error ? (
                    <td
                      colSpan={4}
                      className="px-5 py-3 text-xs text-muted-foreground"
                    >
                      {row instanceof Error
                        ? "Monthly summary unavailable"
                        : "Loading…"}
                    </td>
                  ) : (
                    [row.salary, row.expenses, row.savings, row.remaining].map(
                      (value, i) => (
                        <td key={i} className="px-5 py-3 tabular-nums">
                          {formatMoney(value)}
                          {i === 3 && row.unknown > 0 ? " *" : ""}
                        </td>
                      )
                    )
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

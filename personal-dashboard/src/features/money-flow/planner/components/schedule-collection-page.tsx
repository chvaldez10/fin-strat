"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePlanner, type PlannerData } from "../use-planner";
import {
  isSchedulePurpose,
  schedulePurpose,
  schedulePurposeLabels,
  schedulePurposes,
} from "../schedule-purpose";
import { formatMoney } from "../../calculations";
import { PlannerShell, PlannerLoading } from "./planner-shell";
import { ScheduleEditor } from "./schedule-editor";
import { ScheduleCollectionList } from "./schedule-collection-list";
import { localToday } from "../../formatting";
import { MONEY_PATH, monthLink } from "../../routes";
import { ALL_ACCOUNTS, activityAccountKey } from "../activity-canvas-account";
import type { Payment } from "../types";

export function ScheduleCollectionPage() {
  const planner = usePlanner();
  const { data, month } = planner;
  const selectedPurpose = useSearchParams().get("purpose");
  const purpose = isSchedulePurpose(selectedPurpose) ? selectedPurpose : null;
  const [editor, setEditor] = useState<
    PlannerData["schedules"][number] | "new" | null
  >(null);
  const [status, setStatus] = useState("all");
  const today = localToday();
  const asOf = month === today.slice(0, 7) ? today : month + "-31";
  const versionsBySeries = new Map<string, PlannerData["scheduleVersions"]>();
  for (const version of data?.scheduleVersions ?? []) {
    const versions = versionsBySeries.get(version.seriesId) ?? [];
    versions.push(version);
    versionsBySeries.set(version.seriesId, versions);
  }
  const chargesBySeries = new Map<string, Payment[]>();
  for (const payment of data?.entries ?? []) {
    if (!payment.seriesId || (purpose && schedulePurpose(payment) !== purpose))
      continue;
    const charges = chargesBySeries.get(payment.seriesId) ?? [];
    charges.push(payment);
    chargesBySeries.set(payment.seriesId, charges);
  }
  const visibleSchedules = (data?.schedules ?? [])
    .map((current) => {
      const versions = versionsBySeries.get(current.seriesId) ?? [];
      const versionOn = (date: string) =>
        versions.find(
          (item) =>
            item.effectiveFrom <= date &&
            (!item.effectiveTo || item.effectiveTo > date)
        );
      const asOfVersion = versionOn(asOf) ?? current;
      const charge = chargesBySeries.get(current.seriesId)?.[0];
      const display =
        purpose && charge && schedulePurpose(asOfVersion) !== purpose
          ? (versionOn(charge.originalDate) ?? asOfVersion)
          : asOfVersion;
      return {
        ...display,
        current,
        versions,
        displayPurpose: purpose && charge ? purpose : schedulePurpose(display),
      };
    })
    .filter(
      (item) =>
        (!purpose || item.displayPurpose === purpose) &&
        (status === "all" || item.status === status)
    );
  let paymentCount = 0;
  let unknownCount = 0;
  let knownOutflow = 0;
  let knownIncome = 0;
  for (const item of visibleSchedules) {
    for (const payment of chargesBySeries.get(item.seriesId) ?? []) {
      paymentCount++;
      if (payment.amountCents === null) unknownCount++;
      else if (payment.kind === "income") knownIncome += payment.amountCents;
      else knownOutflow += payment.amountCents;
    }
  }

  return (
    <PlannerShell
      title="Recurring"
      description="Manage repeating bills, subscriptions, contributions and paycheques."
      actions={
        <Button disabled={!data?.ready} onClick={() => setEditor("new")}>
          <Plus aria-hidden="true" />
          Add schedule
        </Button>
      }
    >
      {!data?.ready ? (
        <PlannerLoading error={planner.error} onRetry={planner.retry} />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <MonthPicker
              aria-label="Schedule month"
              className="w-auto min-w-44"
              value={month}
              onValueChange={planner.setMonth}
            />
            <Select
              value={purpose ?? "all"}
              onValueChange={(value) => {
                const url = new URL(window.location.href);
                if (isSchedulePurpose(value))
                  url.searchParams.set("purpose", value);
                else url.searchParams.delete("purpose");
                window.history.replaceState(null, "", url);
              }}
            >
              <SelectTrigger
                aria-label="Schedule purpose"
                className="w-auto min-w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All purposes</SelectItem>
                {schedulePurposes.map((value) => (
                  <SelectItem key={value} value={value}>
                    {schedulePurposeLabels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger aria-label="Schedule status" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="paused">Paused</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            <span>{paymentCount} scheduled this month</span>
            {(purpose === null || purpose === "income") && (
              <span>
                Income{" "}
                <strong className="text-foreground">
                  {formatMoney(knownIncome)}
                </strong>
              </span>
            )}
            {purpose !== "income" && (
              <span>
                Payments{" "}
                <strong className="text-foreground">
                  {formatMoney(knownOutflow)}
                </strong>
              </span>
            )}
            {unknownCount > 0 && (
              <span>{unknownCount} amounts still unknown</span>
            )}
          </p>
          <section
            aria-label="Schedules"
            className="overflow-hidden rounded-2xl border border-border"
          >
            {visibleSchedules.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                No schedules match these filters.
              </p>
            ) : (
              <ScheduleCollectionList
                items={visibleSchedules}
                chargesBySeries={chargesBySeries}
                accounts={data.accounts}
                month={month}
                canvasLink={(account) =>
                  monthLink(
                    MONEY_PATH,
                    month,
                    account ? activityAccountKey(account) : ALL_ACCOUNTS
                  ) + "&view=expenses"
                }
                onEdit={setEditor}
              />
            )}
          </section>
          {editor && (
            <ScheduleEditor
              month={month}
              accounts={data.accounts}
              item={editor === "new" ? undefined : editor}
              defaultPurpose={purpose ?? undefined}
              onClose={() => setEditor(null)}
            />
          )}
        </>
      )}
    </PlannerShell>
  );
}

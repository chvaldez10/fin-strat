"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useQueries } from "convex/react";
import { api } from "@convex/_generated/api";
import { localToday } from "../../formatting";
import { MONEY_PATH, monthLink } from "../../routes";
import { ALL_ACCOUNTS, activityAccountKey } from "../activity-canvas-account";
import { HOUSEHOLD_CATEGORY } from "../activity";
import { builtInCanvasGroupType } from "../activity-group-types";
import type { ActivityCanvasView } from "../activity-projection";
import type {
  ActivityCanvasData,
  ActivityData,
  ActivityFilter,
} from "../activity-data";
import { deriveActivityWorkspace } from "../activity-workspace-data";
import { monthlyForecast } from "../monthly-forecast";
import type { FinancialAccount } from "../types";
import type { PlannerData } from "../use-planner";
import { ActivityCanvas } from "./activity-canvas";
import {
  reviewList,
  type ActivityDraft,
  type ActivityListPanel,
  type ActivityListView,
  type ActivityPanel,
} from "./activity-panels";
import { ActivitySummary } from "./activity-summary";
import { ActivityWorkspaceSheets } from "./activity-workspace-sheets";
import type { CanvasFrameState } from "./planner-canvas-frame";

export function ActivityWorkspace({
  month,
  onMonthChange,
  data,
  planner,
  frame,
  account,
  openExpenses,
  accountControl,
  onAccountCreated,
}: Readonly<{
  month: string;
  onMonthChange: (month: string) => void;
  data: ActivityData;
  planner: PlannerData;
  frame?: CanvasFrameState;
  account?: FinancialAccount;
  openExpenses: boolean;
  accountControl?: ReactNode;
  onAccountCreated?: (id: string) => void;
}>) {
  const [selection, setSelection] = useState<{
    month: string;
    accountId: string | undefined;
    panel: ActivityPanel;
    open: boolean;
    session: number;
    returnFocus?: HTMLElement;
  } | null>(null);
  const [createdNode, setCreatedNode] = useState<{
    id: string;
    accountId?: string;
  }>();
  const { accounts, entries: plans } = planner;
  const accountId = account?.id;
  const [canvasSelection, setCanvasSelection] = useState<{
    accountId?: string;
    view: ActivityCanvasView;
  }>(() => ({ accountId, view: openExpenses ? "expenses" : "overview" }));
  const selectCanvasView = useCallback(
    (view: ActivityCanvasView) => setCanvasSelection({ accountId, view }),
    [accountId]
  );
  const hasAccounts = accounts.length > 0;
  const requests = useMemo(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (hasAccounts)
      queries.canvas = {
        query: api.plannerActivity.getCanvas,
        args: accountId ? { accountId } : {},
      };
    return queries;
  }, [accountId, hasAccounts]);
  const canvasResult = useQueries(requests).canvas as
    ActivityCanvasData | Error | undefined;
  const canvas = canvasResult instanceof Error ? undefined : canvasResult;
  const accountDetailsLink = (id: string) =>
    monthLink(
      `${MONEY_PATH}/accounts/${encodeURIComponent(id)}`,
      month,
      account ? activityAccountKey(account) : ALL_ACCOUNTS
    );
  const drawer =
    selection?.month === month && selection.accountId === accountId
      ? selection
      : null;
  const show = useCallback(
    (next: ActivityPanel | null) => {
      const activeElement = document.activeElement;
      // A menu item unmounts when it opens a drawer. Return to its trigger.
      const triggerId = activeElement
        ?.closest('[role="menu"]')
        ?.getAttribute("aria-labelledby");
      const origin =
        (triggerId ? document.getElementById(triggerId) : null) ??
        activeElement;
      setSelection((current) => {
        const sameScope =
          current?.month === month && current.accountId === accountId;
        if (!next) return sameScope ? { ...current, open: false } : current;
        if (sameScope && current.open) return { ...current, panel: next };
        return {
          month,
          accountId,
          panel: next,
          open: true,
          session: (current?.session ?? 0) + 1,
          returnFocus: origin instanceof HTMLElement ? origin : undefined,
        };
      });
    },
    [month, accountId]
  );
  const today = localToday();
  const workspace = useMemo(
    () => deriveActivityWorkspace(data, accounts, plans, account, canvas),
    [data, accounts, plans, account, canvas]
  );
  const forecast = useMemo(
    () =>
      !accountId && hasAccounts
        ? monthlyForecast({
            month,
            today,
            entries: data.entries,
            payments: plans,
            paid: planner.forecastPaid,
            accounts,
            accountId: null,
            carryIn: planner.carryInCents,
            openingBalances: planner.review?.openingBalances,
          })
        : undefined,
    [
      accountId,
      hasAccounts,
      month,
      today,
      data.entries,
      plans,
      planner.forecastPaid,
      accounts,
      planner.carryInCents,
      planner.review?.openingBalances,
    ]
  );
  const canLog = accounts.length > 0 && month <= today.slice(0, 7);
  const log = useCallback(
    (draft: ActivityDraft, back?: ActivityListPanel) => {
      if (!hasAccounts) show({ kind: "account" });
      else if (canLog)
        show({
          kind: "entry",
          draft: { ...draft, accountId: draft.accountId ?? accountId },
          back,
        });
    },
    [show, hasAccounts, canLog, accountId]
  );
  const revealNode =
    createdNode?.accountId === accountId ? createdNode?.id : undefined;
  const canLogIncome =
    canLog &&
    (account
      ? account.kind !== "credit"
      : accounts.some((row) => row.kind !== "credit"));
  const builtInView = builtInCanvasGroupType(canvasSelection.view);
  const currentView =
    canvasSelection.accountId === accountId ||
    (builtInView && (builtInView !== "savings" || account?.kind !== "credit"))
      ? canvasSelection.view
      : "overview";
  const mappingStatus =
    hasAccounts && !canvas
      ? canvasResult instanceof Error
        ? "Saved expense cards could not load. Refresh to try again."
        : "Loading expense cards…"
      : undefined;

  // Opening the drawer must not commit a new React Flow tree behind its slide.
  const canvasElement = useMemo(() => {
    const showActivity = (
      filter?: ActivityFilter,
      view: ActivityListView = "recorded"
    ) => show({ kind: "list", view, filter });
    return (
      <ActivityCanvas
        frame={frame}
        month={month}
        onMonthChange={onMonthChange}
        account={account}
        view={currentView}
        onViewChange={selectCanvasView}
        accountControl={accountControl}
        hasAccounts={hasAccounts}
        workspace={workspace}
        revealNode={revealNode}
        onActivity={showActivity}
        onLogBill={
          canLog ? () => log({ category: HOUSEHOLD_CATEGORY }) : undefined
        }
        onAddGroup={
          currentView === "overview" && hasAccounts
            ? () => show({ kind: "canvas-group" })
            : undefined
        }
        onAddItem={
          hasAccounts
            ? (groupId) => show({ kind: "canvas-item", groupId })
            : undefined
        }
        mappingStatus={mappingStatus}
        summary={
          <ActivitySummary
            workspace={workspace}
            account={account}
            canLog={canLog}
            canLogIncome={canLogIncome}
            hasAccounts={hasAccounts}
            forecast={forecast}
            onCashCheck={(view) =>
              show({ kind: "list", view, cashCheck: true })
            }
            onLogExpense={() => log({ kind: "expense" })}
            onLogIncome={() => log({ kind: "income" })}
            onLogSavings={() => log({ kind: "savings" })}
            onActivity={showActivity}
            onReview={() => show(reviewList)}
            onPlan={() => show({ kind: "plan" })}
            onImport={() => show({ kind: "import" })}
            onScheduled={() => show({ kind: "list", view: "scheduled" })}
            onAccount={() => show({ kind: "account" })}
            onUpdateAccount={() => show({ kind: "account", accountId })}
          />
        }
      />
    );
  }, [
    frame,
    month,
    onMonthChange,
    account,
    currentView,
    selectCanvasView,
    accountControl,
    hasAccounts,
    workspace,
    forecast,
    revealNode,
    canLog,
    canLogIncome,
    mappingStatus,
    show,
    log,
    accountId,
  ]);

  return (
    <>
      {canvasElement}
      <ActivityWorkspaceSheets
        drawer={drawer}
        month={month}
        data={data}
        accounts={accounts}
        workspace={workspace}
        planner={planner}
        forecast={forecast}
        accountId={accountId}
        canLog={canLog}
        accountDetailsLink={accountDetailsLink}
        onAccountCreated={onAccountCreated}
        onCanvasNodeCreated={({ id, groupId }) => {
          setCreatedNode({ id, accountId });
          if (groupId) selectCanvasView(groupId);
          show(null);
        }}
        onShow={show}
        onLog={log}
      />
    </>
  );
}

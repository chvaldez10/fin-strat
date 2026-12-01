"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useQueries } from "convex/react";
import { api } from "@convex/_generated/api";
import { localToday } from "../../formatting";
import { MONEY_PATH, monthLink } from "../../routes";
import { ALL_ACCOUNTS, activityAccountKey } from "../activity-canvas-account";
import { HOUSEHOLD_CATEGORY } from "../activity";
import type {
  ActivityCanvasData,
  ActivityData,
  ActivityFilter,
} from "../activity-data";
import { deriveActivityWorkspace } from "../activity-workspace-data";
import type { FinancialAccount, Payment } from "../types";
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
  accounts,
  plans,
  frame,
  account,
  openExpenses,
  accountControl,
  onAccountCreated,
}: Readonly<{
  month: string;
  onMonthChange: (month: string) => void;
  data: ActivityData;
  accounts: FinancialAccount[];
  plans: Payment[];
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
  const accountId = account?.id;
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
      const origin = document.activeElement;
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
  const canEditCanvas = canvas !== undefined;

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
        openExpenses={openExpenses}
        accountControl={accountControl}
        hasAccounts={hasAccounts}
        workspace={workspace}
        revealNode={revealNode}
        onActivity={showActivity}
        onLogBill={
          canLog ? () => log({ category: HOUSEHOLD_CATEGORY }) : undefined
        }
        onAddIncome={canLogIncome ? () => log({ kind: "income" }) : undefined}
        onAddGroup={
          canEditCanvas ? () => show({ kind: "canvas-group" }) : undefined
        }
        onAddItem={
          canEditCanvas
            ? (groupId, groupName) =>
                show({
                  kind: "canvas-item",
                  groupId,
                  groupName,
                  accountId: workspace.canvasGroups.get(groupId)?.accountId,
                })
            : undefined
        }
        summary={
          <ActivitySummary
            workspace={workspace}
            account={account}
            canLog={canLog}
            hasAccounts={hasAccounts}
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
    openExpenses,
    accountControl,
    hasAccounts,
    workspace,
    revealNode,
    canLog,
    canLogIncome,
    canEditCanvas,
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
        accountId={accountId}
        canLog={canLog}
        accountDetailsLink={accountDetailsLink}
        onAccountCreated={onAccountCreated}
        onCanvasNodeCreated={(id) => {
          setCreatedNode({ id, accountId });
          show(null);
        }}
        onShow={show}
        onLog={log}
      />
    </>
  );
}

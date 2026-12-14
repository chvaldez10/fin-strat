"use client";
import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import type { WorkspaceTarget } from "../../persistence/convex-types";
import { useWorkspaceLease } from "../../persistence/use-workspace-lease";
import { WorkspaceSessionBlocked } from "../../components/workspace-session-blocked";
import {
  usePlanner,
  usePlannerMetadata,
  type PlannerData,
} from "../use-planner";
import { PlannerCanvas } from "./planner-canvas";
import { PlannerLoading } from "./planner-shell";
import { MONEY_PATH } from "../../routes";
import { CanvasElementEditor } from "./canvas-element-editor";
import type { FinancialAccount, PaymentKind } from "../types";
import { PlannerWriteContext } from "./planner-write-context";
import { CanvasBudgetSummary } from "./canvas-budget-summary";
import type { ActivityData } from "../activity-data";
import { ActivityWorkspace } from "./activity-workspace";
import { activityCanvasAccount } from "../activity-canvas-account";

type Info = NonNullable<FunctionReturnType<typeof api.plannerCanvas.get>>;
type ActivityView = Readonly<{
  data: ActivityData | undefined;
  account?: FinancialAccount;
  openExpenses: boolean;
  onAccountCreated: (id: string) => void;
}>;
export function PlannerCanvasPage({
  accountId,
  accountControl,
  activity,
}: Readonly<{
  accountId: string;
  accountControl?: ReactNode;
  activity?: ActivityView;
}>) {
  const planner = usePlanner();
  const legacy = usePlannerMetadata();
  const direct = planner.data?.plannerCanvas;
  const selected = activityCanvasAccount(
    planner.data?.accounts ?? [],
    accountId
  );
  const legacyId = selected?.legacyAccountId ?? accountId;
  const target = {
    accountId: direct ? (selected?.id ?? accountId) : legacyId,
    documentId: direct ? undefined : legacy.root?._id,
  };
  const info = useQuery(
    api.plannerCanvas.get,
    direct || target.documentId
      ? {
          accountId: legacyId,
          scope: activity ? "activity" : undefined,
        }
      : "skip"
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {accountControl && !activity && (
        <h1 className="sr-only">Monthly canvas</h1>
      )}
      {!info ? (
        <PlannerLoading
          error={
            planner.error ||
            (info === null && planner.data?.ready
              ? "This account canvas is unavailable."
              : "")
          }
          onRetry={planner.retry}
        />
      ) : (
        <CanvasSession
          key={info.account.id}
          accountControl={accountControl}
          activity={activity}
          target={target}
          info={info}
          data={planner.data}
          month={planner.month}
          onMonthChange={planner.setMonth}
          error={planner.error}
          retry={planner.retry}
        />
      )}
    </div>
  );
}
function CanvasSession({
  accountControl,
  activity,
  target,
  info,
  data,
  month,
  onMonthChange,
  error,
  retry,
}: Readonly<{
  accountControl?: ReactNode;
  activity?: ActivityView;
  target: WorkspaceTarget;
  info: Info;
  data: PlannerData | undefined;
  month: string;
  onMonthChange: (month: string) => void;
  error: string;
  retry: () => void;
}>) {
  // Keep an already-open session through the backend capability cutover.
  const [sessionTarget] = useState(() => target);
  const lease = useWorkspaceLease(sessionTarget);
  const [adding, setAdding] = useState<PaymentKind | null>(null);
  const active = lease.status === "active";
  const access = {
    sessionId: lease.sessionId ?? "",
    canWrite: lease.canWrite,
    onLost: lease.onLost,
  };
  if (lease.status === "checking")
    return <PlannerLoading error="" onRetry={retry} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!active ? (
        <WorkspaceSessionBlocked
          status={lease.status}
          onTakeControl={lease.takeControl}
          onBack={() => window.location.assign(`${MONEY_PATH}/accounts`)}
        />
      ) : !data?.ready || !lease.sessionId || (activity && !activity.data) ? (
        <PlannerLoading error={error} onRetry={retry} />
      ) : (
        <PlannerWriteContext
          value={{
            identity: {
              ...sessionTarget,
              sessionId: lease.sessionId,
            },
            access,
          }}
        >
          {activity?.data ? (
            <ActivityWorkspace
              key={lease.sessionId}
              month={month}
              onMonthChange={onMonthChange}
              data={activity.data}
              planner={data}
              account={activity.account}
              openExpenses={activity.openExpenses}
              accountControl={accountControl}
              onAccountCreated={activity.onAccountCreated}
              frame={{
                account: info.account,
                target: sessionTarget,
                layout: info.layout,
                access,
                month,
                onMonthChange,
              }}
            />
          ) : (
            <PlannerCanvas
              key={lease.sessionId}
              accountControl={accountControl}
              summary={<CanvasBudgetSummary data={data} month={month} />}
              account={info.account}
              accounts={data.accounts}
              items={data.entries}
              month={month}
              onMonthChange={onMonthChange}
              target={sessionTarget}
              layout={info.layout}
              access={access}
              onAdd={setAdding}
            />
          )}
          {adding && (
            <CanvasElementEditor
              key={adding}
              kind={adding}
              month={month}
              accounts={data.accounts}
              sourceAccountId={info.account.id}
              onClose={() => setAdding(null)}
            />
          )}
        </PlannerWriteContext>
      )}
    </div>
  );
}

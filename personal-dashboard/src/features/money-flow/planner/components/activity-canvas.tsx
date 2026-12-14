import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  BackgroundVariant,
  Controls,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import { ChevronLeft, Ellipsis, List, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MonthPicker } from "@/components/ui/month-picker";
import { CanvasGridBackground } from "../../components/canvas-grid-background";
import type {
  CanvasPositions,
  MoneyCanvasNode,
  PlannerEdge,
} from "../../canvas-types";
import { activityAccountName } from "../activity-canvas-account";
import type { ActivityFilter } from "../activity-data";
import {
  activityFlowItems,
  describeActivityGroup,
  projectActivityCanvas,
  type ActivityCanvasView,
} from "../activity-projection";
import type { ActivityWorkspaceData } from "../activity-workspace-data";
import type { FinancialAccount } from "../types";
import {
  PlannerCanvasFrame,
  nodeTypes,
  edgeTypes,
  type CanvasFrameState,
} from "./planner-canvas-frame";

export function ActivityCanvas({
  frame,
  month,
  onMonthChange,
  account,
  view,
  onViewChange,
  accountControl,
  hasAccounts,
  workspace,
  revealNode,
  summary,
  onActivity,
  onLogBill,
  onAddGroup,
  onAddItem,
  mappingStatus,
}: Readonly<{
  frame?: CanvasFrameState;
  month: string;
  onMonthChange: (month: string) => void;
  account?: FinancialAccount;
  view: ActivityCanvasView;
  onViewChange: (view: ActivityCanvasView) => void;
  accountControl?: ReactNode;
  hasAccounts: boolean;
  workspace: ActivityWorkspaceData;
  revealNode?: string;
  summary: ReactNode;
  onActivity: (filter?: ActivityFilter, view?: "scheduled") => void;
  onLogBill?: () => void;
  onAddGroup?: () => void;
  onAddItem?: (groupId?: ActivityCanvasView) => void;
  mappingStatus?: string;
}>) {
  const accountId = account?.id;
  const isOverview = view === "overview";
  const group = describeActivityGroup(workspace, view);
  const overviewTitle = accountControl
    ? "Activity overview"
    : activityAccountName(account);
  const title = group?.label ?? (isOverview ? overviewTitle : "Expense group");
  const addLabel = group
    ? group.type === "household"
      ? "Add bill"
      : group.type === "savings"
        ? "Add savings card"
        : "Add expense card"
    : "Map expense";
  const openGroupTransactions = () => {
    if (group) onActivity(group.filter);
  };
  const items = useMemo(
    () => activityFlowItems(workspace, view, account),
    [workspace, view, account]
  );
  const project = useCallback(
    (positions: CanvasPositions) =>
      projectActivityCanvas(workspace, view, account, items, positions),
    [workspace, view, account, items]
  );
  const fallback = useMemo(
    () => (frame ? null : project({})),
    [frame, project]
  );
  const fallbackFlow =
    useRef<ReactFlowInstance<MoneyCanvasNode, PlannerEdge>>(null);
  const revealedNode = useRef<string>(null);
  useEffect(() => {
    if (
      fallbackFlow.current &&
      revealNode &&
      revealNode !== revealedNode.current &&
      fallback?.nodes.some((node) => node.id === revealNode)
    ) {
      revealedNode.current = revealNode;
      void fallbackFlow.current.fitView({ padding: 0.2 });
    }
  }, [fallback, revealNode]);
  const activate = (id: string) => {
    if (id === "center") onActivity();
    else if (id === `${view}-center`) openGroupTransactions();
    else {
      const item = items.find((item) => item.id === id);
      if (!item) return false;
      if (item.group) onViewChange(item.group);
      else onActivity(item.filter, item.initialView);
    }
    return true;
  };
  const renderHeader = (monthControl: ReactNode) => (
    <header className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 md:flex md:flex-wrap md:gap-x-3">
      <div className="flex min-w-0 items-center gap-1">
        {!isOverview && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to overview"
            onClick={() => onViewChange("overview")}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
        )}
        <h1 className="wrap-anywhere text-sm font-semibold">{title}</h1>
      </div>
      <div className="flex items-center gap-1.5">
        {onAddItem && (isOverview || group) && (
          <Button size="sm" onClick={() => onAddItem(group ? view : undefined)}>
            <Plus aria-hidden="true" /> {addLabel}
          </Button>
        )}
        {(group || onAddGroup) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={group ? "Group actions" : "Canvas actions"}
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {group ? (
                <>
                  <DropdownMenuItem onSelect={openGroupTransactions}>
                    <List aria-hidden="true" /> View transactions
                  </DropdownMenuItem>
                  {view === "household" && onLogBill && (
                    <DropdownMenuItem onSelect={onLogBill}>
                      <Plus aria-hidden="true" /> Log payment
                    </DropdownMenuItem>
                  )}
                </>
              ) : (
                <DropdownMenuItem onSelect={onAddGroup}>
                  <Plus aria-hidden="true" /> Add group
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <div className="col-span-2 flex min-w-0 gap-2 md:ml-auto">
        {accountControl && (
          <div className="min-w-0 flex-1 md:w-40 md:flex-none">
            {accountControl}
          </div>
        )}
        <div className="min-w-0 flex-1 md:flex-none">{monthControl}</div>
      </div>
    </header>
  );
  const canvasSummary = (
    <>
      {isOverview && summary}
      {mappingStatus && (
        <output className="block shrink-0 border-b border-border px-4 py-2 text-xs text-muted-foreground sm:px-6">
          {mappingStatus}
        </output>
      )}
    </>
  );
  if (frame) {
    return (
      <PlannerCanvasFrame
        {...frame}
        scope="activity"
        viewKey={view}
        revealNode={revealNode}
        layoutNamespace={account ? `bank:${account.id}:` : ""}
        header={renderHeader}
        summary={canvasSummary}
        tools={(moveControl) =>
          moveControl && (
            <div className="absolute bottom-4 left-4 z-20 rounded-lg border bg-card p-1 shadow-sm">
              {moveControl}
            </div>
          )
        }
        project={project}
        onActivate={activate}
        inspect={() => null}
        interactionHint={
          group
            ? items.length
              ? "Drag cards to arrange them. Click a card to see its transactions."
              : mappingStatus
                ? ""
                : "Use " + addLabel + " to place your first card."
            : "Use Map expense to add a card, or open a group to see its cards."
        }
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border px-4 py-2 sm:px-6">
        {renderHeader(
          <MonthPicker
            aria-label="Activity month"
            className="md:min-h-9 md:w-auto"
            value={month}
            onValueChange={onMonthChange}
          />
        )}
      </div>
      {canvasSummary}
      {!hasAccounts ? (
        <p className="p-6 text-sm text-muted-foreground">
          Add an account to see its monthly activity.
        </p>
      ) : (
        fallback && (
          <div className="min-h-64 flex-1">
            <ReactFlow<MoneyCanvasNode, PlannerEdge>
              key={`${accountId ?? "all"}:${view}`}
              onInit={(flow) => {
                fallbackFlow.current = flow;
              }}
              nodes={fallback.nodes}
              edges={fallback.edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              nodesDraggable={false}
              nodesConnectable={false}
              edgesFocusable={false}
              deleteKeyCode={null}
              minZoom={0.2}
              maxZoom={2}
              onNodeClick={(_, node) => activate(node.id)}
              onKeyDownCapture={(event) => {
                if (
                  event.key !== "Enter" ||
                  !(event.target instanceof HTMLElement)
                )
                  return;
                const id =
                  event.target.closest<HTMLElement>(".react-flow__node")
                    ?.dataset.id;
                if (id && activate(id)) event.preventDefault();
              }}
            >
              <CanvasGridBackground variant={BackgroundVariant.Dots} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
        )
      )}
    </div>
  );
}

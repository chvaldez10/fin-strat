import Link from "next/link";
import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { displayDate, paymentAmount } from "../../formatting";
import type { ActivityData } from "../activity-data";
import {
  activityListRecords,
  type ActivityWorkspaceData,
} from "../activity-workspace-data";
import type { FinancialAccount } from "../types";
import type { monthlyForecast } from "../monthly-forecast";
import type { PlannerData } from "../use-planner";
import { MonthReviewEditor } from "./month-review-editor";
import { AccountEditor } from "./account-editor";
import { ActivityEntryEditor } from "./activity-entry-editor";
import { ActivityCanvasEditor } from "./activity-canvas-editor";
import {
  builtInCanvasGroupType,
  canvasGroupTypes,
} from "../activity-group-types";
import { ActivityEntryRemoval } from "./activity-entry-removal";
import { ActivityImportEditor } from "./activity-import-editor";
import { ActivityImportReview } from "./activity-import-review";
import { ActivityListSheet } from "./activity-list-sheet";
import { ActivityPlanEditor } from "./activity-plan-editor";
import { ActivityScheduledRemoval } from "./activity-scheduled-removal";
import { PaymentEditor } from "./payment-editor";
import { PlannerSheetHost } from "./planner-form";
import {
  reviewList,
  type ActivityDraft,
  type ActivityListPanel,
  type CreatedCanvasNode,
  type ActivityPanel,
} from "./activity-panels";

export function ActivityWorkspaceSheets({
  drawer,
  ...props
}: Readonly<
  Omit<ComponentProps<typeof ActivityPanels>, "panel"> & {
    drawer: {
      panel: ActivityPanel;
      open: boolean;
      session: number;
      returnFocus?: HTMLElement;
    } | null;
  }
>) {
  if (!drawer) return null;
  return (
    <PlannerSheetHost open={drawer.open} returnFocus={drawer.returnFocus}>
      <ActivityPanels key={drawer.session} {...props} panel={drawer.panel} />
    </PlannerSheetHost>
  );
}

function ActivityPanels({
  panel,
  month,
  data,
  accounts,
  workspace,
  planner,
  forecast,
  accountId,
  canLog,
  accountDetailsLink,
  onAccountCreated,
  onCanvasNodeCreated,
  onShow: show,
  onLog: log,
}: Readonly<{
  panel: ActivityPanel;
  month: string;
  data: ActivityData;
  accounts: FinancialAccount[];
  workspace: ActivityWorkspaceData;
  planner: PlannerData;
  forecast?: ReturnType<typeof monthlyForecast>;
  accountId?: string;
  canLog: boolean;
  accountDetailsLink: (accountId: string) => string;
  onAccountCreated?: (id: string) => void;
  onCanvasNodeCreated: (node: CreatedCanvasNode) => void;
  onShow: (panel: ActivityPanel | null) => void;
  onLog: (draft: ActivityDraft, back?: ActivityListPanel) => void;
}>) {
  if (panel.kind === "canvas-group" || panel.kind === "canvas-item") {
    const back = panel.kind === "canvas-item" ? panel.back : undefined;
    return (
      <ActivityCanvasEditor
        panel={panel}
        month={month}
        accounts={accounts}
        selectedAccountId={accountId}
        groups={workspace.canvasGroups}
        onClose={() => show(back ?? null)}
        onCreated={(node) =>
          back
            ? show({ ...back, view: "scheduled" })
            : onCanvasNodeCreated(node)
        }
      />
    );
  }
  const { scheduled, allScheduled, totals } = workspace;
  const showCategoryActivity = (category: { id: string }) =>
    show({
      kind: "list",
      view: "recorded",
      filter: { categoryId: category.id },
    });
  if (panel.kind === "plan")
    return (
      <ActivityPlanEditor
        month={month}
        data={data}
        bucket={totals.buckets.find((item) => item.id === panel.categoryId)}
        onClose={() => show(null)}
        onLog={canLog ? (category) => log({ category }) : undefined}
        onView={showCategoryActivity}
      />
    );

  const listPanel = panel.kind === "list" ? panel : panel.back;
  const filter = listPanel?.filter;
  const cashCheck = listPanel?.cashCheck ? forecast : undefined;
  const payday = cashCheck?.payday;
  const list = listPanel ? activityListRecords(workspace, filter) : undefined;
  const canvasItem =
    filter?.canvasItemId &&
    workspace.canvasItems.get(filter.canvasItemId)?.item;
  const canvasType =
    canvasItem &&
    (builtInCanvasGroupType(canvasItem.groupId) ??
      workspace.canvasGroups.get(canvasItem.groupId)?.type);
  const itemCategory =
    canvasType &&
    data.categories.find(
      (row) => row.id === canvasGroupTypes[canvasType].categoryId
    );
  const detailsAccount = accounts.find((item) => item.id === filter?.accountId);
  const bank =
    accounts.find((item) => item.id === accountId && item.kind !== "credit") ??
    accounts.find((item) => item.kind !== "credit");
  const draft = panel.kind === "entry" ? panel.draft : undefined;
  const draftItemId = draft?.canvasItem?.id ?? draft?.entry?.groupItemId;
  const draftItem = draftItemId && workspace.canvasItems.get(draftItemId)?.item;
  const availablePayments = draft?.imported ? allScheduled : scheduled;
  const entryPayments = draftItem
    ? availablePayments.filter((payment) => {
        if (draftItem.seriesId) return payment.seriesId === draftItem.seriesId;
        const scheduledBill = workspace.scheduledBill(payment);
        return !scheduledBill || scheduledBill.id === draftItem.id;
      })
    : availablePayments;
  const cardPayment = filter?.type === "cardPayment";
  const incomingTransfer =
    filter?.type === "transfer" && filter.direction === "in";
  const transferSource = incomingTransfer
    ? accounts.find(
        (item) => item.id !== filter.accountId && item.kind !== "credit"
      )
    : undefined;
  return (
    <>
      {listPanel && list && (
        <ActivityListSheet
          key={JSON.stringify([month, listPanel.view, filter, !!cashCheck])}
          month={month}
          data={
            cashCheck && listPanel.view === "recorded"
              ? {
                  ...list.activity,
                  entries: list.activity.entries.filter((entry) =>
                    cashCheck.cashPostedIds.has(entry._id)
                  ),
                }
              : listPanel.view === "review" && filter?.accountId
                ? data
                : list.activity
          }
          accounts={accounts}
          scopeAccountId={accountId}
          scheduled={
            payday
              ? list.scheduled.filter((payment) =>
                  payday.dueIds.has(payment._id)
                )
              : list.scheduled
          }
          title={
            listPanel.cashCheck && listPanel.view === "recorded"
              ? "Recorded cash activity"
              : payday
                ? payday.date
                  ? "Due before payday"
                  : "Due this month"
                : list.title
          }
          onlyView={!!payday}
          logLabel={
            canvasItem
              ? canvasType === "savings"
                ? "Log contribution"
                : "Log payment"
              : undefined
          }
          initialView={listPanel.view}
          active={panel.kind === "list"}
          filter={listPanel.filter}
          header={
            cashCheck && payday ? (
              <div className="space-y-2 text-sm">
                {payday.date && (
                  <p>
                    Next expected pay {displayDate(payday.date)} ·{" "}
                    {paymentAmount(payday.expectedIncomeCents)}
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Recorded cash
                    </dt>
                    <dd>{paymentAmount(cashCheck.recordedCash)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Cash after due payments
                    </dt>
                    <dd
                      className={
                        (payday.projectedCash ?? 0) < 0
                          ? "font-medium text-destructive"
                          : undefined
                      }
                    >
                      {payday.dueEstimated &&
                        payday.projectedCash !== null &&
                        "≈ "}
                      {paymentAmount(payday.projectedCash)}
                    </dd>
                  </div>
                </dl>
                {payday.dueUncertain && (
                  <p className="text-xs text-muted-foreground">
                    Check the amounts and accounts on these scheduled payments.
                  </p>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    show({
                      ...listPanel,
                      view:
                        listPanel.view === "recorded"
                          ? "scheduled"
                          : "recorded",
                    })
                  }
                >
                  {listPanel.view === "recorded"
                    ? "View payments due"
                    : "View recorded cash activity"}
                </Button>
                {cashCheck.opening === null && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      show({ kind: "opening-cash", back: listPanel })
                    }
                  >
                    Set opening cash
                  </Button>
                )}
              </div>
            ) : canvasType === "household" &&
              canvasItem &&
              !canvasItem.seriesId &&
              !workspace.canvasItems.get(canvasItem.id)?.scheduled.length ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  show({
                    kind: "canvas-item",
                    groupId: canvasItem.groupId,
                    bill: canvasItem,
                    back: listPanel,
                  })
                }
              >
                Plan payment
              </Button>
            ) : (
              detailsAccount && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={accountDetailsLink(detailsAccount.id)}>
                    Account details
                  </Link>
                </Button>
              )
            )
          }
          notice={listPanel.notice ?? list.notice}
          canLog={
            canLog &&
            (!cardPayment || !!bank) &&
            (!incomingTransfer || !!transferSource)
          }
          onClose={() => show(null)}
          onEdit={(entry) => log({ entry }, listPanel)}
          onDelete={(entry) =>
            show({
              kind: "delete-entry",
              entry,
              back: listPanel,
            })
          }
          onRecord={(planned) =>
            log(
              {
                planned,
                canvasItem: canvasItem || undefined,
                category: itemCategory || undefined,
              },
              listPanel
            )
          }
          onEditScheduled={(payment) =>
            show({
              kind: "scheduled-payment",
              payment,
              back: listPanel,
            })
          }
          onDeleteScheduled={(payment) =>
            show({
              kind: "delete-scheduled",
              payment,
              back: listPanel,
            })
          }
          onReview={(row) => show({ kind: "review", row, back: listPanel })}
          onImport={() => show({ kind: "import", back: listPanel })}
          onLog={() => {
            if (canvasItem && itemCategory) {
              log({ canvasItem, category: itemCategory }, listPanel);
              return;
            }
            log(
              {
                accountId: cardPayment
                  ? bank?.id
                  : incomingTransfer
                    ? transferSource?.id
                    : filter?.accountId,
                destinationId: incomingTransfer
                  ? filter.accountId
                  : cardPayment
                    ? (filter?.accountId ??
                      accounts.find(
                        (item) =>
                          item.id === accountId && item.kind === "credit"
                      )?.id)
                    : undefined,
                kind: cardPayment
                  ? "cardPayment"
                  : filter?.type === "income" ||
                      filter?.type === "savings" ||
                      filter?.type === "transfer"
                    ? filter.type
                    : "expense",
                category: data.categories.find(
                  (category) => category.id === listPanel.filter?.categoryId
                ),
                description:
                  filter?.incomeSource !== undefined ? list.title : undefined,
              },
              listPanel
            );
          }}
        />
      )}
      {panel.kind === "entry" && (
        <ActivityEntryEditor
          month={month}
          draft={panel.draft}
          accounts={accounts}
          categories={data.categories}
          scheduled={entryPayments}
          onClose={() => show(panel.back ?? null)}
          onSaved={() =>
            show(
              panel.draft.planned && panel.back?.filter?.subscriptionId
                ? { ...panel.back, view: "recorded" }
                : (panel.back ?? null)
            )
          }
        />
      )}
      {panel.kind === "delete-entry" && (
        <ActivityEntryRemoval
          entry={panel.entry}
          onClose={() => show(panel.back ?? null)}
          onRemoved={() => show(panel.back ?? null)}
        />
      )}
      {panel.kind === "delete-scheduled" && (
        <ActivityScheduledRemoval
          item={panel.payment}
          onClose={() => show(panel.back ?? null)}
          onRemoved={() => show(panel.back ?? null)}
        />
      )}
      {panel.kind === "import" && (
        <ActivityImportEditor
          month={month}
          accounts={accounts}
          defaultAccountId={filter?.accountId ?? accountId}
          onClose={() => show(panel.back ?? reviewList)}
          onImported={(result) =>
            show({
              ...reviewList,
              filter: { accountId: result.accountId },
              notice: `${result.added} added for review · ${result.duplicates} already imported`,
            })
          }
        />
      )}
      {panel.kind === "review" && (
        <ActivityImportReview
          row={panel.row}
          data={data}
          scheduled={allScheduled}
          accountName={
            accounts.find((item) => item.id === panel.row.accountId)?.name ??
            "Account"
          }
          onClose={() => show(panel.back ?? reviewList)}
          onDone={() => show(panel.back ?? reviewList)}
          onLog={(planned) =>
            log({ imported: panel.row, planned }, panel.back ?? reviewList)
          }
        />
      )}
      {panel.kind === "opening-cash" && (
        <MonthReviewEditor
          month={month}
          data={planner}
          suggestion={null}
          openingOnly
          onClose={() => show(panel.back)}
        />
      )}
      {panel.kind === "account" && (
        <AccountEditor
          month={month}
          item={accounts.find((account) => account.id === panel.accountId)}
          onSaved={
            !panel.accountId && onAccountCreated
              ? (id) => {
                  show(null);
                  onAccountCreated(id);
                }
              : undefined
          }
          onClose={() => show(panel.back ?? null)}
        />
      )}
      {panel.kind === "scheduled-payment" && (
        <PaymentEditor
          month={month}
          accounts={accounts}
          item={panel.payment}
          lockedKind
          onClose={() => show(panel.back)}
        />
      )}
    </>
  );
}

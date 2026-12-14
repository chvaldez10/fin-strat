import type { ActivityCategory, ActivityKind } from "../activity";
import type {
  ActivityEntry,
  ActivityFilter,
  ImportedActivity,
  SavedCanvasItem,
} from "../activity-data";
import type { Payment } from "../types";

export type ActivityListView = "recorded" | "review" | "scheduled";

export type ActivityDraft = {
  kind?: ActivityKind;
  accountId?: string;
  destinationId?: string;
  category?: ActivityCategory;
  entry?: ActivityEntry;
  planned?: Payment;
  imported?: ImportedActivity;
  canvasItem?: SavedCanvasItem;
  description?: string;
};

export type CanvasSetupPanel =
  | { kind: "canvas-group" }
  | {
      kind: "canvas-item";
      groupId?: SavedCanvasItem["groupId"];
      bill?: SavedCanvasItem;
      back?: ActivityListPanel;
    };

export type CreatedCanvasNode = {
  id: string;
  groupId?: SavedCanvasItem["groupId"];
};

export type ActivityListPanel = {
  kind: "list";
  view: ActivityListView;
  filter?: ActivityFilter;
  notice?: string;
  cashCheck?: true;
};
export type ActivityPanel =
  | ActivityListPanel
  | CanvasSetupPanel
  | { kind: "entry"; draft: ActivityDraft; back?: ActivityListPanel }
  | { kind: "delete-entry"; entry: ActivityEntry; back?: ActivityListPanel }
  | { kind: "delete-scheduled"; payment: Payment; back?: ActivityListPanel }
  | { kind: "import"; back?: ActivityListPanel }
  | { kind: "review"; row: ImportedActivity; back?: ActivityListPanel }
  | { kind: "plan"; categoryId?: string }
  | { kind: "opening-cash"; back: ActivityListPanel }
  | { kind: "account"; accountId?: string; back?: ActivityListPanel }
  | { kind: "scheduled-payment"; payment: Payment; back: ActivityListPanel };

export const reviewList: ActivityListPanel = { kind: "list", view: "review" };

import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";

export type ActivityData = FunctionReturnType<
  typeof api.plannerActivity.getMonth
>;
export type ActivityEntry = ActivityData["entries"][number];
export type ImportedActivity = ActivityData["pending"][number];
export type ActivityCanvasData = FunctionReturnType<
  typeof api.plannerActivity.getCanvas
>;
export type SavedCanvasGroup = ActivityCanvasData["groups"][number];
export type SavedCanvasItem = ActivityCanvasData["items"][number];

export type ActivityFilter = {
  type?:
    | "income"
    | "spending"
    | "expenses"
    | "savings"
    | "transfer"
    | "cardPayment"
    | "outflow";
  categoryId?: string | null;
  billId?: string;
  subscriptionId?: string;
  canvasGroupId?: SavedCanvasItem["groupId"];
  canvasItemId?: SavedCanvasItem["id"];
  incomeSource?: string;
  accountId?: string;
  direction?: "in" | "out";
};

import type { PaymentKind } from "./types";

export const schedulePurposeLabels = {
  bill: "Bills",
  subscription: "Subscriptions",
  savingsContribution: "Savings contributions",
  income: "Income",
  transfer: "Transfers",
} as const;

export type SchedulePurpose = keyof typeof schedulePurposeLabels;

export const schedulePurposes = Object.keys(
  schedulePurposeLabels
) as SchedulePurpose[];

export function schedulePurpose({
  kind,
  isSubscription,
}: {
  kind: PaymentKind;
  isSubscription: boolean;
}): SchedulePurpose | null {
  switch (kind) {
    case "expense":
      return isSubscription ? "subscription" : "bill";
    case "savings":
      return "savingsContribution";
    case "income":
    case "transfer":
      return kind;
    case "cardPayment":
      return null;
  }
}

export function isSchedulePurpose(
  value: string | null
): value is SchedulePurpose {
  return schedulePurposes.some((purpose) => purpose === value);
}

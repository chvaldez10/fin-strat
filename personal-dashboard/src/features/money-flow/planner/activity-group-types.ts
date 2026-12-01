export const canvasGroupTypes = {
  household: {
    name: "Household bills",
    kind: "expense",
    categoryId: "household",
  },
  expense: { name: "Expenses", kind: "expense", categoryId: "other-expense" },
  subscription: {
    name: "Subscriptions",
    kind: "expense",
    categoryId: "subscriptions",
  },
  savings: { name: "Savings", kind: "savings", categoryId: "other-savings" },
} as const;

export type CanvasGroupType = keyof typeof canvasGroupTypes;

export const builtInCanvasGroups = {
  household: "household",
  expenses: "expense",
  savings: "savings",
} as const satisfies Record<string, CanvasGroupType>;

export function builtInCanvasGroupType(id: string) {
  return Object.hasOwn(builtInCanvasGroups, id)
    ? builtInCanvasGroups[id as keyof typeof builtInCanvasGroups]
    : undefined;
}

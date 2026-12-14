import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { accountFor, bounded, checkDate, checkMoney } from "./planner";
import { categoryTreeReady, findCanvasCategory } from "./canvasCategories";
import {
  categoryKind,
  DEFAULT_CATEGORIES,
  matchesStatement,
  type ActivityValues,
} from "../../src/features/money-flow/planner/activity";
import {
  builtInCanvasGroupType,
  canvasGroupTypes,
} from "../../src/features/money-flow/planner/activity-group-types";

export const MAX_ACTIVITY_ROWS = 1000;
export const MAX_ACTIVITY_CATEGORIES = 80;
type Ctx = QueryCtx | MutationCtx;

export async function requireActivityCanvasAccount(
  ctx: Ctx,
  ownerId: Id<"users">,
  accountId: string
) {
  const account = await accountFor(ctx, ownerId, accountId);
  if (!account) throw new ConvexError("Choose an available account.");
  return account;
}

export async function requireActivityGroup(
  ctx: Ctx,
  ownerId: Id<"users">,
  accountId: string,
  groupId: string
) {
  const builtIn = builtInCanvasGroupType(groupId);
  if (builtIn) return { type: builtIn, parentId: groupId, canvasId: groupId };
  const category = await findCanvasCategory(ctx, ownerId, groupId);
  if (category) {
    if (
      !category.canvasType ||
      category.accountId !== accountId ||
      category.parentId
    )
      throw new ConvexError("Choose a group on this account.");
    return {
      type: category.canvasType,
      parentId: category._id,
      canvasId: category.legacyCanvasId ?? category._id,
    };
  }
  const id = ctx.db.normalizeId("moneyActivityGroups", groupId);
  const group =
    id && !(await categoryTreeReady(ctx, ownerId))
      ? await ctx.db.get(id)
      : null;
  if (!group || group.ownerId !== ownerId || group.accountId !== accountId)
    throw new ConvexError("Choose a group on this account.");
  return { type: group.type, parentId: groupId, canvasId: groupId };
}

export function activityMonth(ctx: Ctx, ownerId: Id<"users">, month: string) {
  return ctx.db
    .query("moneyActivityMonths")
    .withIndex("by_ownerId_and_month", (q) =>
      q.eq("ownerId", ownerId).eq("month", month)
    )
    .unique();
}

export async function activityCategories(ctx: Ctx, ownerId: Id<"users">) {
  const custom = await bounded(
    ctx.db
      .query("moneyActivityCategories")
      .withIndex("by_ownerId_and_accountId", (q) =>
        q.eq("ownerId", ownerId).eq("accountId", undefined)
      )
      .take(MAX_ACTIVITY_CATEGORIES + 1),
    MAX_ACTIVITY_CATEGORIES,
    "activity categories"
  );
  return [
    ...DEFAULT_CATEGORIES,
    ...custom.map(({ _id, name, kind }) => ({ id: _id, name, kind })),
  ];
}

async function activityCategory(
  ctx: Ctx,
  ownerId: Id<"users">,
  id: string | null
) {
  if (id === null) return null;
  const builtin = DEFAULT_CATEGORIES.find((category) => category.id === id);
  if (builtin) return builtin;
  const categoryId = ctx.db.normalizeId("moneyActivityCategories", id);
  if (!categoryId) return null;
  const category = await ctx.db.get("moneyActivityCategories", categoryId);
  return category?.ownerId === ownerId && category.accountId === undefined
    ? category
    : null;
}

/** Present the category path through the existing canvas and report fields. */
export function projectEntryCategory(
  entry: Doc<"moneyActivityEntries">,
  category: Doc<"moneyActivityCategories"> | null | undefined
) {
  if (
    !category?.parentId ||
    !category.canvasType ||
    category.ownerId !== entry.ownerId ||
    category.accountId !== entry.accountId
  )
    return entry;

  return {
    ...entry,
    categoryId: canvasGroupTypes[category.canvasType].categoryId,
    groupItemId: category.legacyCanvasId ?? category._id,
  };
}

export function activityEntries(ctx: Ctx, ownerId: Id<"users">, month: string) {
  return bounded(
    ctx.db
      .query("moneyActivityEntries")
      .withIndex("by_ownerId_and_month", (q) =>
        q.eq("ownerId", ownerId).eq("month", month)
      )
      .take(MAX_ACTIVITY_ROWS + 1),
    MAX_ACTIVITY_ROWS,
    "transactions this month"
  );
}

export function activityImports(ctx: Ctx, ownerId: Id<"users">, month: string) {
  return bounded(
    ctx.db
      .query("moneyActivityImports")
      .withIndex("by_ownerId_and_month", (q) =>
        q.eq("ownerId", ownerId).eq("month", month)
      )
      .take(MAX_ACTIVITY_ROWS + 1),
    MAX_ACTIVITY_ROWS,
    "imported transactions this month"
  );
}

export async function validateActivity(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  month: string,
  values: ActivityValues & Pick<Doc<"moneyActivityEntries">, "groupItemId">
) {
  validateStatementValues(month, values);
  const [source, destination, category] = await Promise.all([
    accountFor(ctx, ownerId, values.accountId),
    values.destinationId === null
      ? null
      : accountFor(ctx, ownerId, values.destinationId),
    activityCategory(ctx, ownerId, values.categoryId),
  ]);
  if (!source || (values.destinationId !== null && !destination))
    throw new ConvexError("Choose an available account.");
  const kind = categoryKind(values.kind);
  const canvasItem = values.groupItemId
    ? await findCanvasCategory(ctx, ownerId, values.groupItemId)
    : null;
  if (values.groupItemId) {
    let type = canvasItem?.canvasType;
    if (canvasItem) {
      if (canvasItem.accountId !== source.id || !canvasItem.parentId)
        throw new ConvexError("Choose a group item on this account.");
    } else {
      const id = ctx.db.normalizeId(
        "moneyActivityGroupItems",
        values.groupItemId
      );
      const legacy =
        id && !(await categoryTreeReady(ctx, ownerId))
          ? await ctx.db.get(id)
          : null;
      if (
        !legacy ||
        legacy.ownerId !== ownerId ||
        legacy.accountId !== source.id
      )
        throw new ConvexError("Choose a group item on this account.");
      type = (
        await requireActivityGroup(ctx, ownerId, source.id, legacy.groupId)
      ).type;
    }
    const group = type ? canvasGroupTypes[type] : null;
    if (!group || group.kind !== kind || values.categoryId !== group.categoryId)
      throw new ConvexError(
        "Choose a transaction type and category matching the group item."
      );
  }
  if (kind ? category?.kind !== kind : values.categoryId !== null)
    throw new ConvexError("Choose a category that matches this activity.");
  if (
    source.kind === "credit" &&
    values.kind !== "expense" &&
    values.kind !== "refund"
  )
    throw new ConvexError("Choose a bank account for this activity.");
  if (source.id === destination?.id)
    throw new ConvexError("Choose two different accounts.");
  if (values.kind === "cardPayment" && destination?.kind !== "credit")
    throw new ConvexError("Choose the credit card you repaid.");
  if (
    values.kind === "transfer" &&
    (!destination || destination.kind === "credit")
  )
    throw new ConvexError("Choose another bank account for the transfer.");
  if (
    values.kind === "savings" &&
    destination &&
    destination.kind !== "savings"
  )
    throw new ConvexError("Choose a savings account as the destination.");
  if (
    destination &&
    !["transfer", "savings", "cardPayment"].includes(values.kind)
  )
    throw new ConvexError("This activity has a single account.");
  return canvasItem;
}

export function validateStatementValues(
  month: string,
  row: { date: string; amountCents: number; description: string }
) {
  checkDate(row.date);
  if (row.date.slice(0, 7) !== month)
    throw new ConvexError("Choose a date in the selected month.");
  checkMoney(row.amountCents);
  if (row.amountCents <= 0)
    throw new ConvexError("Enter an amount greater than zero.");
  if (!row.description.trim() || row.description.length > 160)
    throw new ConvexError("Enter a description up to 160 characters.");
}

export async function ownedActivity(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  id: Id<"moneyActivityEntries">,
  revision: number
) {
  const entry = await ctx.db.get(id);
  if (!entry || entry.ownerId !== ownerId || entry.revision !== revision)
    throw new ConvexError(
      "This transaction changed. Reopen it before editing."
    );
  return entry;
}

export async function pendingImport(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  id: Id<"moneyActivityImports">
) {
  const row = await ctx.db.get(id);
  if (!row || row.ownerId !== ownerId || row.status !== "pending")
    throw new ConvexError(
      "This imported transaction has already been reviewed."
    );
  return row;
}

export function matchedImports(
  ctx: Ctx,
  ownerId: Id<"users">,
  entryId: Id<"moneyActivityEntries">
) {
  return ctx.db
    .query("moneyActivityImports")
    .withIndex("by_ownerId_and_entryId", (q) =>
      q.eq("ownerId", ownerId).eq("entryId", entryId)
    )
    .take(3);
}

export async function attachImport(
  ctx: MutationCtx,
  row: Doc<"moneyActivityImports">,
  entry: ActivityValues,
  entryId: Id<"moneyActivityEntries">
) {
  if (!matchesStatement(entry, row))
    throw new ConvexError("Match the imported date, amount and account.");
  const alreadyMatched = await matchedImports(ctx, row.ownerId, entryId);
  if (alreadyMatched.some((item) => item.accountId === row.accountId))
    throw new ConvexError(
      "This activity already matches an imported row for that account."
    );
  await ctx.db.patch(row._id, { status: "matched", entryId });
}

export async function invalidateReview(
  ctx: MutationCtx,
  ownerId: Id<"users">,
  month: string,
  earliestDate: string
) {
  const record = await activityMonth(ctx, ownerId, month);
  if (record?.reviewedThrough && earliestDate <= record.reviewedThrough)
    await ctx.db.patch(record._id, {
      reviewedThrough: null,
      revision: record.revision + 1,
    });
}

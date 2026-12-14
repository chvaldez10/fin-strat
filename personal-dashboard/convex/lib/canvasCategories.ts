import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import {
  canvasGroupTypes,
  builtInCanvasGroupType,
} from "../../src/features/money-flow/planner/activity-group-types";
import { bounded, settingsFor } from "./planner";

export const MAX_CANVAS_GROUPS = 500;
export const MAX_CANVAS_ITEMS = 2000;
type Ctx = QueryCtx | MutationCtx;

export async function categoryTreeReady(ctx: Ctx, ownerId: Id<"users">) {
  return (await settingsFor(ctx, ownerId))?.categoryMigrationCursor === null;
}

export async function hasLegacyCanvasCategories(
  ctx: Ctx,
  ownerId: Id<"users">
) {
  const [group, item] = await Promise.all([
    ctx.db
      .query("moneyActivityGroups")
      .withIndex("by_ownerId_and_accountId_and_nameKey", (q) =>
        q.eq("ownerId", ownerId)
      )
      .first(),
    ctx.db
      .query("moneyActivityGroupItems")
      .withIndex("by_ownerId_and_accountId_and_groupId_and_nameKey", (q) =>
        q.eq("ownerId", ownerId)
      )
      .first(),
  ]);
  return !!(group || item);
}

export function canvasCategories(
  ctx: Ctx,
  ownerId: Id<"users">,
  accountId?: string
) {
  return bounded(
    ctx.db
      .query("moneyActivityCategories")
      .withIndex("by_ownerId_and_accountId", (q) =>
        accountId === undefined
          ? q.eq("ownerId", ownerId).gt("accountId", undefined)
          : q.eq("ownerId", ownerId).eq("accountId", accountId)
      )
      .take(MAX_CANVAS_GROUPS + MAX_CANVAS_ITEMS + 1),
    MAX_CANVAS_GROUPS + MAX_CANVAS_ITEMS,
    "canvas categories"
  );
}

export function legacyCanvasGroups(
  ctx: Ctx,
  ownerId: Id<"users">,
  accountId?: string
) {
  return bounded(
    ctx.db
      .query("moneyActivityGroups")
      .withIndex("by_ownerId_and_accountId_and_nameKey", (q) =>
        accountId
          ? q.eq("ownerId", ownerId).eq("accountId", accountId)
          : q.eq("ownerId", ownerId)
      )
      .take(MAX_CANVAS_GROUPS + 1),
    MAX_CANVAS_GROUPS,
    "legacy canvas groups"
  );
}

export function legacyCanvasItems(
  ctx: Ctx,
  ownerId: Id<"users">,
  accountId?: string
) {
  return bounded(
    ctx.db
      .query("moneyActivityGroupItems")
      .withIndex("by_ownerId_and_accountId_and_groupId_and_nameKey", (q) =>
        accountId
          ? q.eq("ownerId", ownerId).eq("accountId", accountId)
          : q.eq("ownerId", ownerId)
      )
      .take(MAX_CANVAS_ITEMS + 1),
    MAX_CANVAS_ITEMS,
    "legacy canvas items"
  );
}

export async function legacyCanvasCategories(
  ctx: Ctx,
  ownerId: Id<"users">,
  accountId?: string
) {
  const [groups, items] = await Promise.all([
    legacyCanvasGroups(ctx, ownerId, accountId),
    legacyCanvasItems(ctx, ownerId, accountId),
  ]);
  return { groups, items };
}

export async function findCanvasCategory(
  ctx: Ctx,
  ownerId: Id<"users">,
  canvasId: string
) {
  const id = ctx.db.normalizeId("moneyActivityCategories", canvasId);
  if (id) {
    const category = await ctx.db.get(id);
    return category?.ownerId === ownerId && category.accountId
      ? category
      : null;
  }
  return ctx.db
    .query("moneyActivityCategories")
    .withIndex("by_ownerId_and_legacyCanvasId", (q) =>
      q.eq("ownerId", ownerId).eq("legacyCanvasId", canvasId)
    )
    .unique();
}

/** Copy nodes first, while preserving the canvas IDs used by saved positions. */
async function copyLegacyTree(ctx: MutationCtx, ownerId: Id<"users">) {
  const [{ groups, items }, canonical] = await Promise.all([
    legacyCanvasCategories(ctx, ownerId),
    canvasCategories(ctx, ownerId),
  ]);
  const groupKeys = new Map<string, string>();
  const itemAliases = new Set<string>();
  const names = new Set<string>();
  const nameKey = (
    accountId: string,
    parentId: string | undefined,
    name: string
  ) => JSON.stringify([accountId, parentId, name]);

  for (const row of canonical) {
    if (!row.accountId) continue;
    if (row.parentId && row.legacyCanvasId) itemAliases.add(row.legacyCanvasId);
    if (!row.parentId && row.legacyCanvasId)
      groupKeys.set(row.legacyCanvasId, row._id);
    if (row.nameKey)
      names.add(nameKey(row.accountId, row.parentId, row.nameKey));
  }

  async function copy(
    values: Omit<Doc<"moneyActivityCategories">, "_id" | "_creationTime"> & {
      accountId: string;
      nameKey: string;
    }
  ) {
    const key = nameKey(values.accountId, values.parentId, values.nameKey);
    if (names.has(key))
      throw new ConvexError(
        "Resolve the duplicate canvas category name before migrating: " +
          values.name
      );
    names.add(key);
    return ctx.db.insert("moneyActivityCategories", values);
  }

  await Promise.all(
    groups
      .filter((group) => !groupKeys.has(group._id))
      .map(async (group) => {
        const id = await copy({
          ownerId,
          accountId: group.accountId,
          name: group.name,
          nameKey: group.nameKey,
          kind: canvasGroupTypes[group.type].kind,
          canvasType: group.type,
          legacyCanvasId: group._id,
        });
        groupKeys.set(group._id, id);
      })
  );

  await Promise.all(
    canonical.flatMap((row) => {
      const parent = row.parentId && groupKeys.get(row.parentId);
      if (!parent || !row.accountId || !row.nameKey) return [];
      const key = nameKey(row.accountId, parent, row.nameKey);
      if (names.has(key))
        throw new ConvexError(
          "Resolve the duplicate canvas category name before migrating: " +
            row.name
        );
      names.add(key);
      return [ctx.db.patch(row._id, { parentId: parent })];
    })
  );

  const groupsById = new Map<string, Doc<"moneyActivityGroups">>(
    groups.map((group) => [group._id, group])
  );
  await Promise.all(
    items
      .filter((item) => !itemAliases.has(item._id))
      .map((item) => {
        const group = groupsById.get(item.groupId);
        const type =
          builtInCanvasGroupType(item.groupId) ??
          (group?.accountId === item.accountId ? group.type : undefined);
        if (!type)
          throw new ConvexError("A legacy canvas item has no matching group.");
        return copy({
          ownerId,
          accountId: item.accountId,
          name: item.name,
          nameKey: item.nameKey,
          kind: canvasGroupTypes[type].kind,
          canvasType: type,
          parentId: groupKeys.get(item.groupId) ?? item.groupId,
          legacyCanvasId: item._id,
        });
      })
  );
}

export async function migrateCanvasCategories(
  ctx: MutationCtx,
  ownerId: Id<"users">
) {
  const settings = await settingsFor(ctx, ownerId);
  if (!settings)
    throw new ConvexError(
      "Open Money Flow once before migrating its categories."
    );
  const cursor = settings.categoryMigrationCursor;
  if (cursor === null) return { done: true, updated: 0 };
  if (cursor === undefined) await copyLegacyTree(ctx, ownerId);

  // The indexed owner range is stable because category edits leave the month unchanged.
  const page = await ctx.db
    .query("moneyActivityEntries")
    .withIndex("by_ownerId_and_month", (q) => q.eq("ownerId", ownerId))
    .paginate({ cursor: cursor ?? null, numItems: 100 });
  const links = page.page.flatMap((entry) =>
    entry.groupItemId ? [{ entry, groupItemId: entry.groupItemId }] : []
  );
  await Promise.all(
    links.map(async ({ entry, groupItemId }) => {
      const item = await findCanvasCategory(ctx, ownerId, groupItemId);
      if (
        !item?.parentId ||
        !item.canvasType ||
        item.accountId !== entry.accountId
      )
        throw new ConvexError(
          "A transaction has no matching canvas category: " + entry._id
        );
      if (entry.categoryId !== canvasGroupTypes[item.canvasType].categoryId)
        throw new ConvexError(
          "Review the reporting category for transaction: " + entry._id
        );
      await ctx.db.patch(entry._id, {
        categoryId: item._id,
        groupItemId: undefined,
      });
    })
  );
  await ctx.db.patch(settings._id, {
    categoryMigrationCursor: page.isDone ? null : page.continueCursor,
  });
  return { done: page.isDone, updated: links.length };
}

import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./permissions";
import {
  canvasAccountKey,
  plannerCanvasAccount,
  plannerCanvasArgs,
} from "./lib/planner";
import { ownedDocument } from "./lib/moneyFlowAccess";
import { assertWorkspaceLease } from "./lib/workspaceLease";

const layoutValues = v.object({
  positions: v.record(v.string(), v.object({ x: v.number(), y: v.number() })),
  viewport: v.object({ x: v.number(), y: v.number(), zoom: v.number() }),
});
const layoutScope = v.optional(v.literal("activity"));
// Bank IDs are nonempty. The empty key holds the all-accounts layout.
const layoutKey = (accountId: string, scope?: "activity") =>
  scope === "activity" ? "" : accountId;
export const get = query({
  args: { accountId: v.string(), scope: layoutScope },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const account = await plannerCanvasAccount(ctx, user._id, args.accountId);
    if (!account) return null;
    const key = layoutKey(canvasAccountKey(account), args.scope);
    const layout = await ctx.db
      .query("moneyPlannerLayouts")
      .withIndex("by_ownerId_and_accountId", (q) =>
        q.eq("ownerId", user._id).eq("accountId", key)
      )
      .unique();
    return { account, layout };
  },
});
export const saveLayout = mutation({
  args: {
    ...plannerCanvasArgs,
    sessionId: v.string(),
    scope: layoutScope,
    expectedRevision: v.number(),
    values: layoutValues,
  },
  handler: async (ctx, args) => {
    const ownerId = args.documentId
      ? (await ownedDocument(ctx, args.documentId)).ownerId
      : (await requireUser(ctx))._id;
    const account = await plannerCanvasAccount(ctx, ownerId, args.accountId);
    if (!account) throw new ConvexError("Account canvas unavailable.");
    const accountKey = canvasAccountKey(account);
    await assertWorkspaceLease(ctx, ownerId, accountKey, args.sessionId);
    const key = layoutKey(accountKey, args.scope);
    const values = args.values;
    if (
      Object.keys(values.positions).length > 1000 ||
      Object.values(values.positions).some(
        (p) =>
          !Number.isFinite(p.x) ||
          !Number.isFinite(p.y) ||
          Math.abs(p.x) > 100000 ||
          Math.abs(p.y) > 100000
      ) ||
      !Number.isFinite(values.viewport.x) ||
      !Number.isFinite(values.viewport.y) ||
      Math.abs(values.viewport.x) > 100000 ||
      Math.abs(values.viewport.y) > 100000 ||
      !Number.isFinite(values.viewport.zoom) ||
      values.viewport.zoom < (args.scope === "activity" ? 0.2 : 0.3) ||
      values.viewport.zoom > 2
    )
      throw new ConvexError("Canvas position is outside the supported range.");
    const current = await ctx.db
      .query("moneyPlannerLayouts")
      .withIndex("by_ownerId_and_accountId", (q) =>
        q.eq("ownerId", ownerId).eq("accountId", key)
      )
      .unique();
    if (current && current.revision !== args.expectedRevision)
      return {
        status: "conflict" as const,
        current: {
          revision: current.revision,
          workspace: {
            positions: current.positions,
            viewport: current.viewport,
          },
        },
      };
    const revision = (current?.revision ?? 0) + 1;
    if (current) await ctx.db.patch(current._id, { ...values, revision });
    else
      await ctx.db.insert("moneyPlannerLayouts", {
        ownerId,
        accountId: key,
        ...values,
        revision,
      });
    return { status: "saved" as const, revision, workspace: values };
  },
});

import { ConvexError, v, type Infer } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { ownedDocument, accountRecord } from "./lib/moneyFlowAccess";
import { requireUser } from "./permissions";
import {
  canvasAccountKey,
  plannerCanvasAccount,
  plannerCanvasArgs,
} from "./lib/planner";
import { workspaceLease, WORKSPACE_LEASE_MS } from "./lib/workspaceLease";

const targetArgs = v.object(plannerCanvasArgs);
const sessionArgs = { ...plannerCanvasArgs, sessionId: v.string() };

async function target(
  ctx: QueryCtx | MutationCtx,
  args: Infer<typeof targetArgs>
) {
  if (args.documentId) {
    const document = await ownedDocument(ctx, args.documentId);
    const account = await accountRecord(ctx, document, args.accountId);
    return {
      ownerId: document.ownerId,
      accountId: args.accountId,
      legacy: account,
    };
  }
  const user = await requireUser(ctx);
  const account = await plannerCanvasAccount(ctx, user._id, args.accountId);
  if (!account) throw new ConvexError("Account canvas unavailable.");
  return {
    ownerId: user._id,
    accountId: canvasAccountKey(account),
    legacy: null,
  };
}

// One editing lease per owned bank account, shared with earlier clients.
export const acquire = mutation({
  args: { ...sessionArgs, takeover: v.boolean() },
  handler: async (ctx, args) => {
    const { ownerId, accountId, legacy } = await target(ctx, args);
    if (!/^[a-f0-9-]{36}$/.test(args.sessionId))
      throw new ConvexError("Invalid workspace session.");
    const lease = await workspaceLease(ctx, ownerId, accountId);
    const now = Date.now();
    if (
      lease?.sessionId &&
      lease.sessionId !== args.sessionId &&
      lease.expiresAt > now &&
      !args.takeover
    )
      return { status: "blocked" as const };
    const generation =
      lease?.sessionId === args.sessionId
        ? lease.generation
        : (lease?.generation ?? 0) + 1;
    const value = {
      ownerId,
      accountId,
      sessionId: args.sessionId,
      generation,
      expiresAt: now + WORKSPACE_LEASE_MS,
    };
    if (lease) await ctx.db.patch(lease._id, value);
    else await ctx.db.insert("moneyFlowWorkspaceLeases", value);
    return {
      status: "active" as const,
      generation,
      expiresAt: value.expiresAt,
      serverTime: now,
      ...(legacy && {
        snapshot: { workspace: legacy.workspace, revision: legacy.revision },
      }),
    };
  },
});

export const current = query({
  args: plannerCanvasArgs,
  handler: async (ctx, args) => {
    const { ownerId, accountId } = await target(ctx, args);
    const lease = await workspaceLease(ctx, ownerId, accountId);
    // Mutations enforce expiry. The query notifies clients on takeovers.
    return lease
      ? { sessionId: lease.sessionId, generation: lease.generation }
      : null;
  },
});

export const renew = mutation({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const { ownerId, accountId } = await target(ctx, args);
    const lease = await workspaceLease(ctx, ownerId, accountId);
    const now = Date.now();
    if (lease?.sessionId !== args.sessionId || lease.expiresAt <= now)
      return { status: "blocked" as const };
    const expiresAt = now + WORKSPACE_LEASE_MS;
    await ctx.db.patch(lease._id, { expiresAt });
    return { status: "active" as const, expiresAt, serverTime: now };
  },
});

export const release = mutation({
  args: sessionArgs,
  handler: async (ctx, args) => {
    const { ownerId, accountId } = await target(ctx, args);
    const lease = await workspaceLease(ctx, ownerId, accountId);
    // A late cleanup from the previous owner must never release its successor.
    if (lease?.sessionId === args.sessionId)
      await ctx.db.patch(lease._id, { sessionId: null, expiresAt: 0 });
    return null;
  },
});

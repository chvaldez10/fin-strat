"use client";
import { createContext, useContext } from "react";
import type { WorkspaceTarget } from "../../persistence/convex-types";
import type { WorkspaceWriteAccess } from "../../persistence/workspace-write-access";
export type CanvasWriteContext = {
  identity: WorkspaceTarget & { sessionId: string };
  access: WorkspaceWriteAccess;
};
export const PlannerWriteContext = createContext<
  CanvasWriteContext | undefined
>(undefined);
export function useCanvasWriteContext() {
  return useContext(PlannerWriteContext);
}

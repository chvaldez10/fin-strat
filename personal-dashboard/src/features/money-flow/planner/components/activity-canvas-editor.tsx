"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyField } from "../../components/money-field";
import {
  builtInCanvasGroupType,
  canvasGroupTypes,
  type CanvasGroupType,
} from "../activity-group-types";
import type { FinancialAccount } from "../types";
import type { CanvasSetupPanel } from "./activity-panels";
import { ActivitySelect } from "./activity-select";
import { FormError, PlannerSheet, usePlannerAction } from "./planner-form";
import { useCanvasWriteContext } from "./planner-write-context";

export function ActivityCanvasEditor({
  panel,
  accounts,
  selectedAccountId,
  onClose,
  onCreated,
}: Readonly<{
  panel: CanvasSetupPanel;
  accounts: FinancialAccount[];
  selectedAccountId?: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}>) {
  const item = panel.kind === "canvas-item" ? panel : undefined;
  const fixedAccount = item?.accountId ?? selectedAccountId;
  const [accountId, setAccount] = useState(fixedAccount ?? "");
  const [name, setName] = useState("");
  const [type, setType] = useState<CanvasGroupType>("expense");
  const account = accounts.find((row) => row.id === accountId);
  const groupTypes = (Object.keys(canvasGroupTypes) as CanvasGroupType[])
    .filter((id) => account?.kind !== "credit" || id !== "savings")
    .map((id) => ({ id, name: canvasGroupTypes[id].name }));
  const availableAccounts =
    item && builtInCanvasGroupType(item.groupId) === "savings"
      ? accounts.filter((row) => row.kind !== "credit")
      : accounts;
  const groupType = groupTypes.some(({ id }) => id === type) ? type : "expense";
  const canvas = useCanvasWriteContext();
  const addGroup = useMutation(api.plannerActivity.addCanvasGroup);
  const addItem = useMutation(api.plannerActivity.addCanvasItem);
  const action = usePlannerAction();
  return (
    <PlannerSheet
      title={item ? "Add item" : "Add group"}
      description={
        item
          ? item.groupName
          : "Choose how this group will track money on the account canvas."
      }
      pending={action.busy}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const values = { accountId, name, canvas: canvas?.identity };
          void action.run(async () => {
            const id = item
              ? await addItem({ ...values, groupId: item.groupId })
              : await addGroup({ ...values, type: groupType });
            onCreated(item ? `canvas-item-${id}` : `canvas-group-${id}`);
          });
        }}
      >
        <fieldset className="space-y-4" disabled={action.busy}>
          <legend className="sr-only">
            {item ? "Item details" : "Group details"}
          </legend>
          <MoneyField label={item ? "Item name" : "Group name"}>
            <Input
              aria-label={item ? "Item name" : "Group name"}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={60}
              required
            />
          </MoneyField>
          <ActivitySelect
            label="Account"
            value={accountId}
            options={availableAccounts}
            disabled={!!fixedAccount || action.busy}
            onChange={setAccount}
          />
          {!item && (
            <ActivitySelect
              label="Group type"
              value={groupType}
              options={groupTypes}
              onChange={(value) => setType(value as CanvasGroupType)}
              disabled={action.busy}
            />
          )}
          <FormError message={action.error} />
          <Button
            type="submit"
            className="w-full"
            disabled={!accountId || !name.trim()}
          >
            {action.busy ? "Saving…" : item ? "Create item" : "Create group"}
          </Button>
        </fieldset>
      </form>
    </PlannerSheet>
  );
}

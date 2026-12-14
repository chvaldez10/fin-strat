"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { amountValue } from "../../amounts";
import { localToday } from "../../formatting";
import { FREQUENCIES } from "../recurrence";
import { MoneyField } from "../../components/money-field";
import type { SavedCanvasGroup } from "../activity-data";
import {
  builtInCanvasGroupType,
  canvasGroupTypes,
  type CanvasGroupType,
} from "../activity-group-types";
import type { FinancialAccount } from "../types";
import type { CanvasSetupPanel, CreatedCanvasNode } from "./activity-panels";
import { ActivitySelect } from "./activity-select";
import { FormError, PlannerSheet, usePlannerAction } from "./planner-form";
import { useCanvasWriteContext } from "./planner-write-context";

const paymentOptions = (["monthly", "fortnightly", "once"] as const).map(
  (id) => ({ id, name: FREQUENCIES[id] })
);
type BillFrequency = (typeof paymentOptions)[number]["id"];

export function ActivityCanvasEditor({
  panel,
  month,
  accounts,
  selectedAccountId,
  groups,
  onClose,
  onCreated,
}: Readonly<{
  panel: CanvasSetupPanel;
  month: string;
  accounts: FinancialAccount[];
  selectedAccountId?: string;
  groups: ReadonlyMap<string, SavedCanvasGroup>;
  onClose: () => void;
  onCreated: (node: CreatedCanvasNode) => void;
}>) {
  const item = panel.kind === "canvas-item" ? panel : undefined;
  const [groupId, setGroup] = useState(item?.groupId ?? "expenses");
  const [accountChoice, setAccount] = useState("");
  const bill = item?.bill;
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState("");
  const [startDate, setStartDate] = useState(() => {
    const today = localToday();
    return today.startsWith(month) ? today : month + "-01";
  });
  const [frequency, setFrequency] = useState<BillFrequency>("monthly");
  const [type, setType] = useState<CanvasGroupType>("expense");
  const selectedGroup = item ? groups.get(groupId) : undefined;
  const itemType = item
    ? (selectedGroup?.type ?? builtInCanvasGroupType(groupId))
    : undefined;
  const canPlan = itemType === "household";
  const hasAmount = !!amount.trim();
  const fixedAccount =
    bill?.accountId ?? selectedGroup?.accountId ?? selectedAccountId;
  const availableAccounts =
    itemType === "savings"
      ? accounts.filter((account) => account.kind !== "credit")
      : accounts;
  const proposedAccount =
    fixedAccount ||
    accountChoice ||
    (availableAccounts.length === 1 ? availableAccounts[0].id : "");
  const account = availableAccounts.find((row) => row.id === proposedAccount);
  const accountId = account?.id ?? "";
  const groupTypes = (Object.keys(canvasGroupTypes) as CanvasGroupType[])
    .filter((id) => account?.kind !== "credit" || id !== "savings")
    .map((id) => ({ id, name: canvasGroupTypes[id].name }));
  const groupType = groupTypes.some(({ id }) => id === type) ? type : "expense";
  const expenseGroups = [
    { id: "household", name: canvasGroupTypes.household.name },
    { id: "expenses", name: canvasGroupTypes.expense.name },
    ...Array.from(groups.values())
      .filter(
        (group) =>
          group.type !== "savings" &&
          (!selectedAccountId || group.accountId === selectedAccountId)
      )
      .map((group) => {
        const payer = selectedAccountId
          ? undefined
          : accounts.find((row) => row.id === group.accountId);
        return {
          id: group.id,
          name: payer ? group.name + " · " + payer.name : group.name,
        };
      }),
  ];
  const title = bill
    ? "Plan payment"
    : !item
      ? "Add group"
      : !item.groupId
        ? "Map expense"
        : itemType === "household"
          ? "Add bill"
          : itemType === "savings"
            ? "Add savings card"
            : "Add expense card";
  const groupName =
    selectedGroup?.name ?? (itemType && canvasGroupTypes[itemType].name);
  const canvas = useCanvasWriteContext();
  const addGroup = useMutation(api.plannerActivity.addCanvasGroup);
  const addItem = useMutation(api.plannerActivity.addCanvasItem);
  const action = usePlannerAction();
  return (
    <PlannerSheet
      title={title}
      description={
        bill
          ? "Set the amount and payment dates for " + bill.name + "."
          : canPlan
            ? "Add a bill to " +
              groupName +
              " and include its payments in your monthly plan."
            : item?.groupId
              ? "Create a card in " +
                groupName +
                ". Log payments from the card as they happen."
              : item
                ? "Choose a group and the account that pays this expense."
                : "Choose how this group will track money on the account canvas."
      }
      pending={action.busy}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!accountId || !name.trim() || (item && !itemType)) return;
          const values = { accountId, name, canvas: canvas?.identity };
          void action.run(async () => {
            if (item) {
              const amountCents = canPlan ? amountValue(amount) : null;
              if (amountCents === 0)
                throw new Error("Enter a payment amount greater than zero.");
              const payment =
                amountCents === null
                  ? undefined
                  : { amountCents, frequency, startDate, month };
              if (bill && !payment) throw new Error("Enter a payment amount.");
              const id = await addItem({ ...values, groupId, payment });
              onCreated({ id: "canvas-item-" + id, groupId });
            } else {
              const id = await addGroup({ ...values, type: groupType });
              onCreated({ id: "canvas-group-" + id });
            }
          });
        }}
      >
        <fieldset className="space-y-4" disabled={action.busy}>
          <legend className="sr-only">
            {item ? "Card details" : "Group details"}
          </legend>
          <MoneyField label={item ? "Card name" : "Group name"}>
            <Input
              aria-label={item ? "Card name" : "Group name"}
              placeholder={
                itemType === "household" ? "e.g. Mortgage" : undefined
              }
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={60}
              readOnly={!!bill}
              required
            />
          </MoneyField>
          {item && !item.groupId && (
            <ActivitySelect
              label="Expense group"
              value={groupId}
              options={expenseGroups}
              onChange={setGroup}
              disabled={action.busy}
            />
          )}
          <ActivitySelect
            label={item ? "Paying account" : "Account"}
            value={accountId}
            options={availableAccounts}
            disabled={!!fixedAccount || action.busy}
            onChange={setAccount}
          />
          {canPlan && (
            <>
              <MoneyField
                label={
                  bill
                    ? "Payment amount (CAD)"
                    : "Payment amount (CAD, optional)"
                }
              >
                <Input
                  aria-label="Payment amount (CAD)"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required={!!bill}
                />
              </MoneyField>
              {(hasAmount || bill) && (
                <>
                  <MoneyField label="First payment date">
                    <DatePicker
                      aria-label="First payment date"
                      className="w-full"
                      value={startDate}
                      onValueChange={setStartDate}
                    />
                  </MoneyField>
                  <ActivitySelect
                    label="Repeats"
                    value={frequency}
                    options={paymentOptions}
                    onChange={(value) => {
                      const option = paymentOptions.find(
                        (option) => option.id === value
                      );
                      if (option) setFrequency(option.id);
                    }}
                  />
                </>
              )}
            </>
          )}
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
            disabled={
              !accountId ||
              !name.trim() ||
              (item && !itemType) ||
              (!!bill && !hasAmount) ||
              (canPlan && hasAmount && !startDate)
            }
          >
            {action.busy
              ? "Saving…"
              : bill
                ? "Save payment schedule"
                : item
                  ? "Add card"
                  : "Create group"}
          </Button>
        </fieldset>
      </form>
    </PlannerSheet>
  );
}

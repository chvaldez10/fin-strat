"use client";
import { useId, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import type { PlannerData } from "../use-planner";
import { PlannerSheet, FormError, usePlannerAction } from "./planner-form";
import { MoneyField as Field } from "../../components/money-field";
import { amountText, amountValue } from "../../amounts";

export function MonthReviewEditor({
  month,
  data,
  suggestion,
  openingOnly = false,
  onClose,
}: Readonly<{
  month: string;
  data: PlannerData;
  suggestion: number | null;
  openingOnly?: boolean;
  onClose: () => void;
}>) {
  const reviewedId = useId();
  const bankAccounts = data.accounts.filter(
    (account) => account.kind !== "credit"
  );
  const [baseReview] = useState(data.review);
  const [opening, setOpening] = useState(() =>
    Object.fromEntries(
      bankAccounts.map((account) => [
        account.id,
        amountText(data.review?.openingBalances?.[account.id] ?? null),
      ])
    )
  );
  const savedOpening = baseReview?.openingBalances;
  const openingChanged = bankAccounts.some(
    (account) =>
      opening[account.id] !== amountText(savedOpening?.[account.id] ?? null)
  );
  const [carryIn, setIn] = useState(amountText(data.carryInCents)),
    [carryOut, setOut] = useState(
      amountText(data.review?.carryOutCents ?? null)
    ),
    [closed, setClosed] = useState(data.review?.closed ?? false);
  const save = useMutation(api.moneyPlanner.saveReview),
    action = usePlannerAction();
  return (
    <PlannerSheet
      title={openingOnly ? "Set opening cash" : "Review month and carryover"}
      description={
        openingOnly
          ? "Enter the money in your chequing accounts on the first day of this month."
          : "Confirm your actual cash for the month. Scheduled amounts are not a verified bank balance."
      }
      onClose={onClose}
      pending={action.busy}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action.run(
            () =>
              save({
                month,
                expectedRevision: baseReview?.revision ?? 0,
                carryInCents: amountValue(carryIn, true),
                carryOutCents: amountValue(carryOut, true),
                closed,
                ...(openingChanged
                  ? {
                      openingBalances: Object.fromEntries(
                        Object.entries(opening).flatMap(
                          ([accountId, value]) => {
                            const cents = amountValue(value, true);
                            return cents === null ? [] : [[accountId, cents]];
                          }
                        )
                      ),
                    }
                  : {}),
              }),
            onClose
          );
        }}
      >
        <fieldset disabled={action.busy} className="space-y-5">
          <legend className="sr-only">Monthly review</legend>
          <Field label="Confirmed cash carried into this month (CAD)">
            <Input
              aria-label="Cash carried in (CAD)"
              inputMode="decimal"
              value={carryIn}
              placeholder="Not confirmed"
              onChange={(e) => setIn(e.target.value)}
            />
            {!openingOnly && (
              <p className="text-xs text-muted-foreground">
                Enter the cash available at the start of this month.
              </p>
            )}
          </Field>
          {!openingOnly && (
            <>
              <Field label="Confirmed cash to carry into next month (CAD)">
                <Input
                  aria-label="Cash carried out (CAD)"
                  inputMode="decimal"
                  value={carryOut}
                  placeholder="Not confirmed"
                  onChange={(e) => setOut(e.target.value)}
                />
                {suggestion !== null && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setOut(amountText(suggestion))}
                  >
                    Use calculated estimate
                  </Button>
                )}
                <p className="text-xs text-muted-foreground">
                  Check your actual cash before confirming. Money already moved
                  to savings is not included automatically.
                </p>
              </Field>
              {bankAccounts.length > 0 && (
                <fieldset className="space-y-3 border-t border-border pt-4">
                  <legend className="text-sm font-medium">
                    Opening balances by account
                  </legend>
                  <p className="text-xs text-muted-foreground">
                    Enter each balance as of the first of the month. Leave
                    unknown balances blank.
                  </p>
                  {bankAccounts.map((account) => (
                    <Field
                      key={account.id}
                      label={account.name + " opening balance (CAD)"}
                    >
                      <Input
                        aria-label={account.name + " opening balance (CAD)"}
                        inputMode="decimal"
                        value={opening[account.id] ?? ""}
                        onChange={(event) =>
                          setOpening((values) => ({
                            ...values,
                            [account.id]: event.target.value,
                          }))
                        }
                      />
                    </Field>
                  ))}
                </fieldset>
              )}
              <label
                htmlFor={reviewedId}
                className="flex min-h-11 items-start gap-2 py-2 text-sm"
              >
                <Checkbox
                  id={reviewedId}
                  className="mt-0.5"
                  checked={closed}
                  onCheckedChange={(checked) => setClosed(checked === true)}
                />
                Month reviewed — preserve its planned payments. Uncheck to
                reopen and edit.
              </label>
            </>
          )}
          <FormError message={action.error} />
          <Button type="submit" className="w-full">
            {action.busy
              ? "Saving…"
              : openingOnly
                ? "Save opening cash"
                : "Save month review"}
          </Button>
        </fieldset>
      </form>
    </PlannerSheet>
  );
}

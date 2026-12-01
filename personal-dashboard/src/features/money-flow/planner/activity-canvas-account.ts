import type { FinancialAccount } from "./types";

export const ALL_ACCOUNTS = "all";

export function activityAccountKey(account: FinancialAccount) {
  return account.legacyAccountId ?? account.id;
}

export function activityCanvasAccount(
  accounts: readonly FinancialAccount[],
  selection: string
) {
  return accounts.find(
    (account) =>
      activityAccountKey(account) === selection || account.id === selection
  );
}

export function activityAccountName(
  account?: Pick<FinancialAccount, "name" | "institution">
) {
  if (!account) return "All accounts";
  return account.institution &&
    !account.name.toLowerCase().includes(account.institution.toLowerCase())
    ? `${account.name} (${account.institution})`
    : account.name;
}

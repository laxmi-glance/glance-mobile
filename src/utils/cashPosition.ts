import type { BankAccount } from "../types/dashboard";

export type CashPosition = {
  /** Sum of latest statement balances in the books currency, or null when none is known. */
  total: number | null;
  meta: string;
};

/** Whether *account* is kept in the books currency (an account without a currency is). */
export function inBooksCurrency(account: { currency?: string | null }, books: string): boolean {
  return !account.currency || account.currency.toUpperCase() === books.toUpperCase();
}

/**
 * A credit card. Its statement balance is the amount owed, not cash in the bank (backend
 * bank.statement_processor.credit_card: account_type "CreditCard").
 */
export function isCreditCard(account: { account_type?: string | null }): boolean {
  const type = String(account.account_type || "")
    .trim()
    .toLowerCase();
  return type === "creditcard" || type === "credit_card";
}

function hasBalance(account: BankAccount): boolean {
  const raw = account.latest_balance;
  return raw != null && raw !== "" && !Number.isNaN(Number(raw));
}

/**
 * The Cash position card: the latest statement balances of the books-currency bank accounts.
 * Foreign-currency accounts, accounts with no statement yet and credit cards (whose balance is
 * the amount owed) are listed, not added.
 */
export function summariseCashPosition(accounts: BankAccount[], books: string): CashPosition {
  const cards = accounts.filter(isCreditCard).length;
  const banks = accounts.filter((acc) => !isCreditCard(acc));
  const counted = banks.filter((acc) => inBooksCurrency(acc, books) && hasBalance(acc));
  const foreign = banks.filter((acc) => !inBooksCurrency(acc, books)).length;
  const noStatement = banks.filter((acc) => inBooksCurrency(acc, books) && !hasBalance(acc)).length;
  const parts = [
    counted.length
      ? `Across ${counted.length} bank account${counted.length === 1 ? "" : "s"}`
      : banks.length === 0
        ? "No bank accounts"
        : banks.some(hasBalance)
          ? "No statement balance for the books-currency accounts"
          : "No statement balance yet",
    noStatement && counted.length ? `${noStatement} without a statement` : null,
    foreign ? `${foreign} in other currencies` : null,
    cards ? `${cards} credit card${cards === 1 ? "" : "s"} not counted` : null,
  ].filter(Boolean);
  return {
    total: counted.length
      ? counted.reduce((sum, acc) => sum + Number(acc.latest_balance), 0)
      : null,
    meta: parts.join(" · "),
  };
}

/**
 * One account's latest statement balance in its own currency. A card's balance is the amount
 * owed; below zero the card was overpaid and is in credit.
 */
export function cashAccountAmount(
  account: BankAccount,
  books: string,
  format: { books: (value: number) => string; other: (value: number, code: string) => string }
): string {
  if (!hasBalance(account)) {
    return "No statement";
  }
  const amount = Number(account.latest_balance);
  const card = isCreditCard(account);
  const shown = card ? Math.abs(amount) : amount;
  const formatted = inBooksCurrency(account, books)
    ? format.books(shown)
    : format.other(shown, String(account.currency).toUpperCase());
  if (!card) {
    return formatted;
  }
  return amount < 0 ? `${formatted} in credit` : `${formatted} owed`;
}

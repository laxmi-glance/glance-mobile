export function formatMoney(value?: string | number | null, currency = "INR"): string {
  if (value == null || value === "") {
    return "—";
  }
  const amount = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(amount)) {
    return String(value);
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency || "INR",
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || ""}`.trim();
  }
}

/**
 * The signed-in company's books (base) currency. Ledgers, journals, reports, the dashboard and
 * document amounts are all kept in it. Set by TaxRegimeProvider from GET /tax/regime/.
 */
let booksCurrency = "INR";

export function setBooksCurrency(code?: string | null): void {
  booksCurrency = String(code || "INR").toUpperCase();
}

export function getBooksCurrency(): string {
  return booksCurrency;
}

/** An amount in the company's books currency (Indian grouping for INR). */
export function formatBooks(value?: string | number | null, compact = false): string {
  if (value == null || value === "") {
    return "—";
  }
  const amount = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(amount)) {
    return String(value);
  }
  const currency = booksCurrency;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : undefined, {
      style: "currency",
      currency,
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : 2,
    }).format(amount);
  } catch {
    return formatMoney(amount, currency);
  }
}

export function humanizeKey(value?: string | null): string {
  if (!value) {
    return "—";
  }
  return value.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/** "Invoice in USD @ 85.25" for an invoice in another currency than the books, else null. */
export function foreignInvoiceLine(
  document: { invoice_currency?: string | null; exchange_rate_applied?: string | number | null },
  baseCurrency: string
): string | null {
  const code = String(document.invoice_currency || "").toUpperCase();
  if (!code || code === String(baseCurrency || "").toUpperCase()) {
    return null;
  }
  const rate = Number(document.exchange_rate_applied);
  return Number.isFinite(rate) && rate > 0
    ? `Invoice in ${code} @ ${rate.toLocaleString(undefined, { maximumFractionDigits: 4 })}`
    : `Invoice in ${code}`;
}

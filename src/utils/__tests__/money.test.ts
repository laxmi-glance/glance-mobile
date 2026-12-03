import {
  foreignInvoiceLine,
  formatBooks,
  formatMoney,
  getBooksCurrency,
  humanizeKey,
  setBooksCurrency,
} from "../money";

describe("formatMoney", () => {
  test("returns a dash for empty values", () => {
    expect(formatMoney(null)).toBe("—");
    expect(formatMoney(undefined)).toBe("—");
    expect(formatMoney("")).toBe("—");
  });

  test("returns the original text when the amount is not a number", () => {
    expect(formatMoney("not-a-number")).toBe("not-a-number");
  });

  test("formats a numeric amount with the runtime currency formatter", () => {
    expect(formatMoney(1234.5, "INR")).toBe(
      new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format(1234.5)
    );
  });
});

describe("formatBooks", () => {
  test("returns a dash for empty values", () => {
    expect(formatBooks(null)).toBe("—");
    expect(formatBooks("")).toBe("—");
  });

  test("uses Indian grouping for standard amounts", () => {
    expect(formatBooks(1234567.5)).toBe(
      new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        notation: "standard",
        maximumFractionDigits: 2,
      }).format(1234567.5)
    );
  });

  test("uses compact Indian notation", () => {
    expect(formatBooks(1234567, true)).toBe(
      new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(1234567)
    );
  });
});

describe("humanizeKey", () => {
  test("returns a dash for empty values", () => {
    expect(humanizeKey(null)).toBe("—");
    expect(humanizeKey("")).toBe("—");
  });

  test("turns snake case into title case", () => {
    expect(humanizeKey("purchase_invoice")).toBe("Purchase Invoice");
  });
});

describe("books currency", () => {
  afterEach(() => setBooksCurrency(null));

  test("formats in the company's books currency once it is known", () => {
    setBooksCurrency("aed");
    expect(getBooksCurrency()).toBe("AED");
    expect(formatBooks(1500)).toBe(
      new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: "AED",
        notation: "standard",
        maximumFractionDigits: 2,
      }).format(1500)
    );
    setBooksCurrency(null);
    expect(getBooksCurrency()).toBe("INR");
  });

  test("notes an invoice in a foreign currency", () => {
    expect(
      foreignInvoiceLine({ invoice_currency: "USD", exchange_rate_applied: "85.25" }, "INR")
    ).toBe(`Invoice in USD @ ${(85.25).toLocaleString(undefined, { maximumFractionDigits: 4 })}`);
    expect(foreignInvoiceLine({ invoice_currency: "USD" }, "INR")).toBe("Invoice in USD");
    expect(foreignInvoiceLine({ invoice_currency: "inr" }, "INR")).toBeNull();
    expect(foreignInvoiceLine({}, "INR")).toBeNull();
  });
});

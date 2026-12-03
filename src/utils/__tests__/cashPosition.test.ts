import { cashAccountAmount, summariseCashPosition } from "../cashPosition";

describe("summariseCashPosition", () => {
  it("adds books-currency statement balances and lists the rest", () => {
    expect(
      summariseCashPosition(
        [
          { id: "a", currency: "INR", latest_balance: "1000.5" },
          { id: "b", currency: null, latest_balance: 500 },
          { id: "c", currency: "USD", latest_balance: 200 },
          { id: "d", currency: "INR", latest_balance: null },
        ],
        "INR"
      )
    ).toEqual({
      total: 1500.5,
      meta: "Across 2 bank accounts · 1 without a statement · 1 in other currencies",
    });
  });

  it("shows no total when no books-currency account has a statement", () => {
    expect(
      summariseCashPosition(
        [
          { id: "c", currency: "USD", latest_balance: 200 },
          { id: "d", currency: "INR", latest_balance: null },
        ],
        "INR"
      )
    ).toEqual({
      total: null,
      meta: "No statement balance for the books-currency accounts · 1 in other currencies",
    });
    expect(summariseCashPosition([{ id: "d", currency: "INR" }], "INR")).toEqual({
      total: null,
      meta: "No statement balance yet",
    });
  });

  it("says the books-currency accounts lack statements when only foreign ones have them", () => {
    expect(
      summariseCashPosition([{ id: "e", currency: "EUR", latest_balance: 50 }], "INR")
    ).toEqual({
      total: null,
      meta: "No statement balance for the books-currency accounts · 1 in other currencies",
    });
  });

  it("leaves credit cards out of the cash total", () => {
    expect(
      summariseCashPosition(
        [
          { id: "a", account_type: "Bank", currency: "INR", latest_balance: 500000 },
          { id: "k", account_type: "CreditCard", currency: "INR", latest_balance: 80000 },
        ],
        "INR"
      )
    ).toEqual({ total: 500000, meta: "Across 1 bank account · 1 credit card not counted" });
  });

  it("says there is no bank account when the company only has cards", () => {
    expect(
      summariseCashPosition(
        [{ id: "k", account_type: "CreditCard", currency: "INR", latest_balance: 100 }],
        "INR"
      )
    ).toEqual({ total: null, meta: "No bank accounts · 1 credit card not counted" });
  });
});

describe("cashAccountAmount", () => {
  const format = {
    books: (value: number) => `B${value}`,
    other: (value: number, code: string) => `${code}${value}`,
  };

  it("words a card balance as owed, or in credit when overpaid", () => {
    expect(
      cashAccountAmount({ id: "k", account_type: "CreditCard", latest_balance: 800 }, "INR", format)
    ).toBe("B800 owed");
    expect(
      cashAccountAmount(
        { id: "k", account_type: "CreditCard", latest_balance: -500 },
        "INR",
        format
      )
    ).toBe("B500 in credit");
  });

  it("shows other accounts in their own currency and says when there is no statement", () => {
    expect(cashAccountAmount({ id: "a", currency: "USD", latest_balance: 20 }, "INR", format)).toBe(
      "USD20"
    );
    expect(cashAccountAmount({ id: "a", latest_balance: null }, "INR", format)).toBe(
      "No statement"
    );
  });
});

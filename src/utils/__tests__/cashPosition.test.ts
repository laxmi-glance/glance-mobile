import { summariseCashPosition } from "../cashPosition";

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
});

import { apiRequest } from "./api.service";

/** One money-movement entry in the append-only cash ledger */
export interface CashTransaction {
  id: string;
  /** Business day the money moved, "YYYY-MM-DD" */
  transaction_date: string;
  type:
    | "order_payment"
    | "order_payment_reversal"
    | "expense"
    | "expense_reversal"
    | "old_payment"
    | "old_payment_reversal"
    | "manual_adjustment";
  direction: "in" | "out";
  amount: number;
  balance_before: number;
  balance_after: number;
  ref_type: string | null;
  ref_id: string | null;
  order_id: string | null;
  customer_id: string | null;
  order_no: number | null;
  customer_name: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export interface DayCashTransactions {
  date: string;
  total_in: number;
  total_out: number;
  /** Balance in hand after this day's last entry (null when no entries) */
  balance_in_hand: number | null;
  transactions: CashTransaction[];
}

export interface CashBalance {
  date: string;
  balance_in_hand: number;
  today_total_in: number;
  today_total_out: number;
}

export const cashTransactionsService = {
  /** GET /api/v1/cash-transactions?date=YYYY-MM-DD — partner only */
  listByDay: (date: string) =>
    apiRequest<DayCashTransactions>(
      `/api/v1/cash-transactions?date=${encodeURIComponent(date)}`
    ),

  /** GET /api/v1/cash-transactions/balance — partner and staff */
  balance: () => apiRequest<CashBalance>("/api/v1/cash-transactions/balance"),
};

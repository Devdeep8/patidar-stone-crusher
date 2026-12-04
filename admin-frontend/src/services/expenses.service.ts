import { apiRequest } from "./api.service";

export type ExpenseCategory = "diesel" | "operation" | "maintenance" | "wages" | "other";

export interface AdminExpense {
  id: string;
  expense_date: string;
  category: ExpenseCategory;
  amount: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DayExpenses {
  date: string;
  total: number;
  expenses: AdminExpense[];
}

export const expensesService = {
  listByDay: (date: string) =>
    apiRequest<DayExpenses>(`/api/v1/expenses?date=${encodeURIComponent(date)}`),

  remove: (id: string) =>
    apiRequest<{ id: string; deleted: boolean }>(`/api/v1/expenses/${id}`, {
      method: "DELETE",
    }),
};

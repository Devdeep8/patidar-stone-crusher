import { apiRequest } from "./api.service";

export interface AdminOldPayment {
  id: string;
  payment_date: string;
  payer_name: string;
  amount: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DayOldPayments {
  date: string;
  total: number;
  old_payments: AdminOldPayment[];
}

export const oldPaymentsService = {
  listByDay: (date: string) =>
    apiRequest<DayOldPayments>(`/api/v1/old-payments?date=${encodeURIComponent(date)}`),

  updateAmount: (id: string, amount: number) =>
    apiRequest<AdminOldPayment>(`/api/v1/old-payments/${id}`, {
      method: "PATCH",
      body: { amount },
    }),

  remove: (id: string) =>
    apiRequest<{ id: string; deleted: boolean }>(`/api/v1/old-payments/${id}`, {
      method: "DELETE",
    }),
};

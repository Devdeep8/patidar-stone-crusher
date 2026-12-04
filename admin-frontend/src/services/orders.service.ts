import { apiRequest } from "./api.service";

export interface AdminOrder {
  id: string;
  order_no: number;
  order_date: string;
  customer_id: string;
  total_amount: number;
  amount_received: number;
  status: "unpaid" | "partially_paid" | "paid";
  created_at: string;
  customer?: {
    id: string;
    name: string;
    phone: string;
  };
}

export interface OrdersResponse {
  items: AdminOrder[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

export const ordersService = {
  list: (params: { page: number; limit: number; q?: string }) => {
    const query = new URLSearchParams({
      page: String(params.page),
      limit: String(params.limit),
    });
    if (params.q) query.set("q", params.q);
    return apiRequest<OrdersResponse>(`/api/v1/orders?${query.toString()}`);
  },

  correctAmounts: (
    id: string,
    amounts: { total_amount: number; amount_received: number },
  ) =>
    apiRequest<AdminOrder>(`/api/v1/orders/${id}`, {
      method: "PATCH",
      body: amounts,
    }),
};

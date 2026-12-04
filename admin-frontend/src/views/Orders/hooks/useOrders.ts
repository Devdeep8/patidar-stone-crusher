"use client";

import { useCallback } from "react";
import { IconEdit } from "@tabler/icons-react";
import { useDataTable } from "@/common/hooks/useDataTable";
import type { DataColumn, FilterConfig } from "@/common/dataTable";
import { ordersService, type AdminOrder } from "@/services/orders.service";

export const ORDER_FILTERS: FilterConfig[] = [
  {
    type: "search",
    key: "q",
    placeholder: "Search order number, customer, or phone…",
    ariaLabel: "Search orders",
  },
];

export function useOrderColumns(onCorrect: (order: AdminOrder) => void): DataColumn<AdminOrder>[] {
  return [
    {
      key: "order_no",
      header: "Order",
      type: "text",
      width: "w-24",
      accessor: (order) => `#${order.order_no}`,
    },
    {
      key: "customer",
      header: "Customer",
      type: "text",
      accessor: (order) => order.customer?.name ?? "—",
      subAccessor: (order) => order.customer?.phone,
    },
    {
      key: "order_date",
      header: "Order date",
      type: "date",
      width: "w-32",
      accessor: (order) => order.order_date,
    },
    {
      key: "total_amount",
      header: "Order total",
      type: "text",
      align: "right",
      accessor: (order) => formatINR(order.total_amount),
    },
    {
      key: "amount_received",
      header: "Received",
      type: "text",
      align: "right",
      accessor: (order) => formatINR(order.amount_received),
    },
    {
      key: "status",
      header: "Status",
      type: "badge",
      accessor: (order) => order.status.replace("_", " "),
      capitalize: true,
      variants: {
        paid: "default",
        "partially paid": "secondary",
        unpaid: "outline",
      },
    },
    {
      key: "actions",
      header: "",
      align: "right",
      width: "w-16",
      type: "actions",
      actions: [
        {
          key: "correct",
          icon: IconEdit,
          label: (order) => `Correct amounts for order #${order.order_no}`,
          onClick: onCorrect,
        },
      ],
    },
  ];
}

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

export function useOrders() {
  const fetcher = useCallback(
    ({ page, limit, filters }: { page: number; limit: number; filters: Record<string, string> }) =>
      ordersService.list({ page, limit, q: filters.q?.trim() || undefined }),
    [],
  );

  return useDataTable<AdminOrder>({
    fetcher,
    initialFilters: { q: "" },
    pageSize: 20,
  });
}

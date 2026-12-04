"use client";

import { useCallback } from "react";
import { IconTrash } from "@tabler/icons-react";
import { useDataTable } from "@/common/hooks/useDataTable";
import type { DataColumn } from "@/common/dataTable";
import { expensesService, type AdminExpense } from "@/services/expenses.service";

export const businessToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export const EXPENSE_CATEGORIES = {
  diesel: "Diesel",
  operation: "Operation",
  maintenance: "Maintenance",
  wages: "Wages",
  other: "Other",
} satisfies Record<AdminExpense["category"], string>;

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

export function useExpenseColumns(onDelete: (expense: AdminExpense) => void): DataColumn<AdminExpense>[] {
  return [
    {
      key: "category",
      header: "Category",
      type: "text",
      accessor: (expense) => EXPENSE_CATEGORIES[expense.category],
      subAccessor: (expense) => expense.note,
    },
    {
      key: "amount",
      header: "Amount",
      type: "text",
      width: "w-36",
      align: "right",
      accessor: (expense) => formatINR(expense.amount),
    },
    {
      key: "created_at",
      header: "Entered",
      type: "date",
      width: "w-32",
      accessor: (expense) => expense.created_at,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      width: "w-16",
      type: "actions",
      actions: [
        {
          key: "delete",
          icon: IconTrash,
          label: (expense) => `Delete ${EXPENSE_CATEGORIES[expense.category]} expense`,
          onClick: onDelete,
          destructive: true,
        },
      ],
    },
  ];
}

export function useExpenses() {
  const fetcher = useCallback(
    async ({ filters }: { page: number; limit: number; filters: Record<string, string> }) => {
      const date = filters.date || businessToday();
      const data = await expensesService.listByDay(date);
      return {
        items: data.expenses,
        pagination: {
          page: 1,
          limit: Math.max(data.expenses.length, 1),
          totalItems: data.expenses.length,
          totalPages: 1,
        },
      };
    },
    [],
  );

  return useDataTable<AdminExpense>({
    fetcher,
    initialFilters: { date: businessToday() },
    pageSize: 100,
  });
}

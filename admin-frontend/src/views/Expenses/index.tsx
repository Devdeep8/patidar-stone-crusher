"use client";

import { useCallback, useState } from "react";
import { IconLoader, IconTrash } from "@tabler/icons-react";
import { DataTable } from "@/common/components/DataTable";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/services/api.service";
import { expensesService, type AdminExpense } from "@/services/expenses.service";
import {
  businessToday,
  EXPENSE_CATEGORIES,
  useExpenseColumns,
  useExpenses,
} from "@/views/Expenses/hooks/useExpenses";

export function Expenses() {
  const {
    items,
    pagination,
    loading,
    error,
    setFilter,
    refresh,
  } = useExpenses();
  const [selectedDate, setSelectedDate] = useState(businessToday());
  const [deleting, setDeleting] = useState<AdminExpense | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openDelete = useCallback((expense: AdminExpense) => {
    setDeleting(expense);
    setDeleteError(null);
  }, []);

  const confirmDelete = async () => {
    if (!deleting || saving) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await expensesService.remove(deleting.id);
      setDeleting(null);
      await refresh();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Could not delete the expense.");
    } finally {
      setSaving(false);
    }
  };

  const columns = useExpenseColumns(openDelete);
  const total = items.reduce((sum, expense) => sum + expense.amount, 0);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Expenses</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review daily expenses. Deleting an entry records a balancing ledger correction.
        </p>
      </div>

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter("date", selectedDate);
        }}
      >
        <label className="grid gap-1 text-sm font-medium">
          Expense date
          <input
            type="date"
            max={businessToday()}
            required
            value={selectedDate}
            onChange={(event) => setSelectedDate(event.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3"
          />
        </label>
        <Button type="submit" variant="outline">Load day</Button>
      </form>

      {!loading && !error ? (
        <p className="text-sm font-medium text-muted-foreground">
          Day total: {new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 2,
          }).format(total)}
        </p>
      ) : null}

      <DataTable
        columns={columns}
        data={items}
        rowKey={(expense) => expense.id}
        loading={loading}
        error={error}
        onRetry={refresh}
        emptyMessage="No expenses found for this day."
        pagination={pagination}
        skeletonRows={6}
      />

      <Dialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setDeleting(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete expense?</DialogTitle>
            <DialogDescription>
              Delete the {deleting ? EXPENSE_CATEGORIES[deleting.category].toLowerCase() : ""} expense of{" "}
              {deleting
                ? new Intl.NumberFormat("en-IN", {
                    style: "currency",
                    currency: "INR",
                    maximumFractionDigits: 2,
                  }).format(deleting.amount)
                : ""}. A matching correction will be added to the cash ledger.
            </DialogDescription>
          </DialogHeader>

          {deleteError ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {deleteError}
            </p>
          ) : null}

          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />} disabled={saving}>
              Cancel
            </DialogClose>
            <Button variant="destructive" onClick={confirmDelete} disabled={saving}>
              {saving ? <IconLoader className="animate-spin" /> : <IconTrash />}
              Delete expense
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

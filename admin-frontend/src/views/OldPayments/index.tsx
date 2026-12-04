"use client";

import { useCallback, useState } from "react";
import { IconLoader, IconPencil, IconTrash } from "@tabler/icons-react";
import { DataTable } from "@/common/components/DataTable";
import type { DataColumn } from "@/common/dataTable";
import { useDataTable } from "@/common/hooks/useDataTable";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/services/api.service";
import {
  oldPaymentsService,
  type AdminOldPayment,
} from "@/services/old-payments.service";

const businessToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const formatINR = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

export function OldPayments() {
  const fetcher = useCallback(
    async ({ filters }: { page: number; limit: number; filters: Record<string, string> }) => {
      const data = await oldPaymentsService.listByDay(filters.date || businessToday());
      return {
        items: data.old_payments,
        pagination: {
          page: 1,
          limit: Math.max(data.old_payments.length, 1),
          totalItems: data.old_payments.length,
          totalPages: 1,
        },
      };
    },
    [],
  );
  const { items, pagination, loading, error, filters, setFilter, refresh } =
    useDataTable<AdminOldPayment>({
      fetcher,
      initialFilters: { date: businessToday() },
      pageSize: 100,
    });
  const [selectedDate, setSelectedDate] = useState(businessToday());
  const [deleting, setDeleting] = useState<AdminOldPayment | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminOldPayment | null>(null);
  const [amount, setAmount] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openEdit = useCallback((payment: AdminOldPayment) => {
    setEditing(payment);
    setAmount(String(payment.amount));
    setEditError(null);
  }, []);

  const saveAmount = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || saving) return;
    setSaving(true);
    setEditError(null);
    try {
      await oldPaymentsService.updateAmount(editing.id, Number(amount));
      setEditing(null);
      await refresh();
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : "Could not update the old payment amount.");
    } finally {
      setSaving(false);
    }
  };

  const openDelete = useCallback((payment: AdminOldPayment) => {
    setDeleting(payment);
    setDeleteError(null);
  }, []);

  const confirmDelete = async () => {
    if (!deleting || saving) return;
    setSaving(true);
    setDeleteError(null);
    try {
      await oldPaymentsService.remove(deleting.id);
      setDeleting(null);
      await refresh();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Could not delete the old payment.");
    } finally {
      setSaving(false);
    }
  };

  const columns: DataColumn<AdminOldPayment>[] = [
    {
      key: "payer_name",
      header: "Payer",
      type: "text",
      accessor: (payment) => payment.payer_name,
      subAccessor: (payment) => payment.note,
    },
    {
      key: "amount",
      header: "Amount",
      type: "text",
      width: "w-36",
      align: "right",
      accessor: (payment) => formatINR(payment.amount),
    },
    {
      key: "created_at",
      header: "Payment date",
      type: "date",
      width: "w-32",
      accessor: (payment) => payment.payment_date,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      width: "w-24",
      type: "actions",
      actions: [
        {
          key: "edit",
          icon: IconPencil,
          label: (payment) => `Edit amount for ${payment.payer_name}`,
          onClick: openEdit,
        },
        {
          key: "delete",
          icon: IconTrash,
          label: (payment) => `Delete old payment from ${payment.payer_name}`,
          onClick: openDelete,
          destructive: true,
        },
      ],
    },
  ];

  const total = Math.round(items.reduce((sum, payment) => sum + payment.amount, 0) * 100) / 100;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Old Payments</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review old-paper-book payments. Deletion adds a balancing cash-ledger correction.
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
          Payment date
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

      <div className="flex min-h-6 items-center gap-2 text-sm font-medium text-muted-foreground" aria-live="polite">
        {loading ? <IconLoader className="size-4 animate-spin" aria-hidden="true" /> : null}
        <span>
          {loading
            ? `Loading old payments for ${filters.date || businessToday()}…`
            : error
              ? "Could not load old payments."
              : `Day total for ${filters.date || businessToday()}: ${formatINR(total)}`}
        </span>
      </div>

      <DataTable
        columns={columns}
        data={items}
        rowKey={(payment) => payment.id}
        loading={loading}
        error={error}
        onRetry={refresh}
        emptyMessage="No old payments found for this day."
        pagination={pagination}
        skeletonRows={6}
      />

      <Dialog
        open={!!editing}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setEditing(null);
            setEditError(null);
          }
        }}
      >
        <DialogContent>
          <form onSubmit={saveAmount} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Update old payment amount?</DialogTitle>
              <DialogDescription>
                Update the amount for {editing?.payer_name ?? ""}. The payment list and selected day total will refresh.
                A balancing cash-ledger correction will be added; existing ledger entries are not changed.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor="old-payment-amount">Amount (₹)</Label>
              <Input
                id="old-payment-amount"
                type="number"
                min="0.01"
                max="9999999"
                step="0.01"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </div>

            {editError ? (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {editError}
              </p>
            ) : null}

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />} disabled={saving}>
                Cancel
              </DialogClose>
              <Button
                type="submit"
                disabled={saving || !amount || Number(amount) === editing?.amount}
              >
                {saving ? <IconLoader className="animate-spin" /> : <IconPencil />}
                Save amount
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
            <DialogTitle>Delete old payment?</DialogTitle>
            <DialogDescription>
              Delete the {deleting?.payer_name ?? ""} payment of{" "}
              {deleting ? formatINR(deleting.amount) : ""}. A matching cash-ledger correction will be added.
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
              Delete old payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

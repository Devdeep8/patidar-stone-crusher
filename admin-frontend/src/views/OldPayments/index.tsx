"use client";

import { useCallback, useState } from "react";
import { IconLoader, IconTrash } from "@tabler/icons-react";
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
  const { items, pagination, loading, error, setFilter, refresh } =
    useDataTable<AdminOldPayment>({
      fetcher,
      initialFilters: { date: businessToday() },
      pageSize: 100,
    });
  const [selectedDate, setSelectedDate] = useState(businessToday());
  const [deleting, setDeleting] = useState<AdminOldPayment | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
      header: "Entered",
      type: "date",
      width: "w-32",
      accessor: (payment) => payment.created_at,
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
          label: (payment) => `Delete old payment from ${payment.payer_name}`,
          onClick: openDelete,
          destructive: true,
        },
      ],
    },
  ];

  const total = items.reduce((sum, payment) => sum + payment.amount, 0);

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

      {!loading && !error ? (
        <p className="text-sm font-medium text-muted-foreground">Day total: {formatINR(total)}</p>
      ) : null}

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

"use client";

import { useCallback, useState } from "react";
import { IconLoader } from "@tabler/icons-react";
import { DataTable } from "@/common/components/DataTable";
import { FilterBar } from "@/common/components/FilterBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { ordersService, type AdminOrder } from "@/services/orders.service";
import { ORDER_FILTERS, useOrderColumns, useOrders } from "@/views/Orders/hooks/useOrders";

export function Orders() {
  const {
    items,
    pagination,
    loading,
    error,
    filters,
    setFilter,
    setPage,
    refresh,
  } = useOrders();
  const [editing, setEditing] = useState<AdminOrder | null>(null);
  const [total, setTotal] = useState("");
  const [received, setReceived] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openCorrection = useCallback((order: AdminOrder) => {
    setEditing(order);
    setTotal(String(order.total_amount));
    setReceived(String(order.amount_received));
    setSaveError(null);
  }, []);

  const closeCorrection = () => {
    if (!saving) setEditing(null);
  };

  const saveCorrection = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await ordersService.correctAmounts(editing.id, {
        total_amount: Number(total),
        amount_received: Number(received),
      });
      setEditing(null);
      await refresh();
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Could not correct order amounts.");
    } finally {
      setSaving(false);
    }
  };

  const columns = useOrderColumns(openCorrection);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <h1 className="font-heading text-2xl font-semibold">Orders</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Review orders and correct recorded amounts. Changes to money received create a balancing ledger entry.
        </p>
      </div>

      <FilterBar config={ORDER_FILTERS} values={filters} onChange={setFilter} />

      <DataTable
        columns={columns}
        data={items}
        rowKey={(order) => order.id}
        loading={loading}
        error={error}
        onRetry={refresh}
        emptyMessage="No orders found."
        pagination={pagination}
        onPageChange={setPage}
        skeletonRows={10}
      />

      <Dialog open={!!editing} onOpenChange={(open) => !open && closeCorrection()}>
        <DialogContent>
          <form onSubmit={saveCorrection} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Correct order #{editing?.order_no}</DialogTitle>
              <DialogDescription>
                Changing the received amount adds an in/out correction to the append-only cash ledger.
                Changing only the order total does not move cash.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor="order-total">Order total (₹)</Label>
              <Input
                id="order-total"
                type="number"
                min="0.01"
                max="9999999"
                step="0.01"
                required
                value={total}
                onChange={(event) => setTotal(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="order-received">Total received (₹)</Label>
              <Input
                id="order-received"
                type="number"
                min="0"
                max="9999999"
                step="0.01"
                required
                value={received}
                onChange={(event) => setReceived(event.target.value)}
              />
            </div>

            {saveError ? (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {saveError}
              </p>
            ) : null}

            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />} disabled={saving}>
                Cancel
              </DialogClose>
              <Button
                type="submit"
                disabled={
                  saving ||
                  !total ||
                  received === "" ||
                  (Number(total) === editing?.total_amount &&
                    Number(received) === editing?.amount_received)
                }
              >
                {saving && <IconLoader className="animate-spin" />}
                Save correction
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

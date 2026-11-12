"use client";

// src/views/DashboardView.tsx
// Daily order book: day stepper, big summary numbers, tappable order list.
// The selected day lives in the URL (?date=YYYY-MM-DD) so returning from an
// order's detail page (browser back) restores the day the user was viewing.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { StatusBadge } from "@/components/StatusBadge";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { currentDay, formatINR, fullDayLabel, shiftDay } from "@/lib/format";
import { ordersService, type Order } from "@/services/orders.service";
import { expensesService, type DayExpenses } from "@/services/expenses.service";
import { oldPaymentsService, type DayOldPayments } from "@/services/oldPayments.service";
import { cashTransactionsService, type CashBalance } from "@/services/cashTransactions.service";

export function DashboardView() {
  const { t, lang } = useLanguage();
  const router = useRouter();

  // Restore the browsed day from the URL when returning via back/forward —
  // without this the view remounts on today and the user loses their place.
  const dayFromUrl = () => {
    const date = new URLSearchParams(window.location.search).get("date") ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= currentDay() ? date : currentDay();
  };

  const [day, setDayState] = useState(dayFromUrl);

  // Keep the URL in sync (replace — stepper taps are not history entries)
  const setDay = (next: string) => {
    setDayState(next);
    router.replace(next === currentDay() ? "/dashboard" : `/dashboard?date=${next}`, { scroll: false });
  };

  const [orders, setOrders] = useState<Order[] | null>(null);
  const [expenses, setExpenses] = useState<DayExpenses | null>(null);
  const [oldPayments, setOldPayments] = useState<DayOldPayments | null>(null);
  const [balance, setBalance] = useState<CashBalance | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  // "YYYY-MM-DD" <-> Date for the calendar, anchored at noon UTC so the
  // calendar day never shifts across timezones.
  const dayToDate = (day: string) => {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12));
  };
  const dateToDay = (date: Date) => {
    const shifted = new Date(date.getTime() + 12 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
  };

  const load = useCallback(async (targetDay: string) => {
    setLoading(true);
    setFailed(false);
    try {
      // All calls together — the expense and old-payment totals are part of
      // the day's ledger; a list failure must not blank the orders.
      const [ordersResult, expensesResult, oldPaymentsResult, balanceResult] = await Promise.allSettled([
        ordersService.listByDay(targetDay),
        expensesService.listByDay(targetDay),
        oldPaymentsService.listByDay(targetDay),
        cashTransactionsService.balance()
      ]);
      if (ordersResult.status === "rejected") throw ordersResult.reason;
      setOrders(ordersResult.value);
      setExpenses(expensesResult.status === "fulfilled" ? expensesResult.value : null);
      setOldPayments(oldPaymentsResult.status === "fulfilled" ? oldPaymentsResult.value : null);
      setBalance(balanceResult.status === "fulfilled" ? balanceResult.value : null);
    } catch {
      setOrders(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const isToday = day === currentDay();

  useEffect(() => {
    load(day);
  }, [day, load]);

  const summary = useMemo(() => {
    const list = orders ?? [];
    const totalAmount = list.reduce((sum, order) => sum + order.total_amount, 0);
    const orderReceived = list.reduce((sum, order) => sum + order.amount_received, 0);
    // Old payments are money received this day for pre-app orders — they are
    // real cash in, so they count in the day's received and net income.
    const oldReceived = oldPayments?.total ?? 0;
    const totalReceived = orderReceived + oldReceived;
    // Real cash in hand for the operator: received minus the day's expenses.
    // Pending (udhaar) money is NOT counted — it's not in hand yet.
    const netIncome = totalReceived - (expenses?.total ?? 0);
    return {
      count: list.length,
      totalAmount,
      totalReceived,
      orderReceived,
      oldReceived,
      pending: Math.max(0, totalAmount - orderReceived),
      netIncome,
    };
  }, [orders, expenses, oldPayments]);

  const cards = [
    { label: t("dashboard.totalOrders"), value: String(summary.count), tone: "text-stone-900" },
    { label: t("dashboard.totalAmount"), value: formatINR(summary.totalAmount), tone: "text-stone-900" },
    { label: t("dashboard.totalReceived"), value: formatINR(summary.totalReceived), tone: "text-green-700" },
    { label: t("dashboard.totalPending"), value: formatINR(summary.pending), tone: "text-red-600" },
  ];

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-16">
      {/* Day stepper — arrows plus a "today" shortcut */}
      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setDay(shiftDay(day, -1))}
          aria-label="Previous day"
          className="flex size-14 shrink-0 items-center justify-center rounded-xl border-2 border-stone-300 bg-white text-stone-700 hover:bg-stone-50 active:bg-stone-100"
        >
          <ChevronLeft className="size-8" />
        </button>
        <div className="flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-stone-200 bg-white px-2 text-xl font-extrabold text-stone-900">
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger
              aria-label={t("dashboard.title")}
              title={t("dashboard.title")}
              className="flex size-11 shrink-0 items-center justify-center rounded-lg text-orange-700 hover:bg-orange-50 active:bg-orange-100"
            >
              <CalendarDays className="size-7" />
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="center">
              <Calendar
                mode="single"
                selected={dayToDate(day)}
                defaultMonth={dayToDate(day)}
                // Future days are not selectable
                disabled={{ after: dayToDate(currentDay()) }}
                onSelect={(selected) => {
                  if (selected) {
                    setDay(dateToDay(selected));
                    setCalendarOpen(false);
                  }
                }}
              />
            </PopoverContent>
          </Popover>
          <span className="min-w-0 truncate">{fullDayLabel(day, lang)}</span>
          {!isToday && (
            <button
              type="button"
              onClick={() => setDay(currentDay())}
              className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg border-2 border-orange-600 px-2 text-base font-bold text-orange-700 hover:bg-orange-50 active:bg-orange-100"
            >
              <CalendarClock className="size-5" />
              {t("dashboard.today")}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setDay(shiftDay(day, 1))}
          disabled={isToday}
          aria-label="Next day"
          className="flex size-14 shrink-0 items-center justify-center rounded-xl border-2 border-stone-300 bg-white text-stone-700 hover:bg-stone-50 active:bg-stone-100 disabled:cursor-not-allowed disabled:border-stone-200 disabled:text-stone-300 disabled:hover:bg-white"
        >
          <ChevronRight className="size-8" />
        </button>
      </div>

      {/* Carry the browsed day so the form prefills it for back-dating */}
      <Link
        href={!isToday ? `/new?date=${day}` : "/new"}
        className="mt-4 flex h-16 items-center justify-center rounded-xl bg-orange-600 text-2xl font-extrabold text-white hover:bg-orange-700 active:bg-orange-800"
      >
        {t("dashboard.newOrder")}
      </Link>

      {/* Money in hand — from the cash ledger (always "now", not the browsed day) */}
      {balance && (
        <div className="mt-4 rounded-xl border-2 border-orange-600 bg-orange-50 p-4">
          <p className="text-base font-semibold text-orange-700">{t("dashboard.balanceInHand")}</p>
          <p className="mt-1 text-4xl font-extrabold tracking-tight text-orange-800">
            {formatINR(balance.balance_in_hand)}
          </p>
          <p className="mt-1 text-base font-semibold text-orange-700/80">
            {t("dashboard.balanceTodayNote", {
              in: formatINR(balance.today_total_in),
              out: formatINR(balance.today_total_out)
            })}
          </p>
        </div>
      )}

      {/* Summary cards */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {cards.map((card) => (
          <div key={card.label} className="rounded-xl border-2 border-stone-200 bg-white p-4">
            <p className="text-base font-semibold text-stone-500">{card.label}</p>
            <p className={`mt-1 text-3xl font-extrabold tracking-tight ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      {/* Net income — cash actually in hand: received − expenses. Pending
          (udhaar) is excluded; it's not money in hand for the operator. */}
      <div className="mt-3 rounded-xl border-2 border-stone-200 bg-white p-4">
        <p className="text-base font-semibold text-stone-500">{t("dashboard.netIncome")}</p>
        <p
          className={`mt-1 text-4xl font-extrabold tracking-tight ${
            summary.netIncome >= 0 ? "text-green-700" : "text-red-600"
          }`}
        >
          {formatINR(summary.netIncome)}
        </p>
        <p className="mt-1 text-base font-semibold text-stone-500">
          {t("dashboard.netIncomeBreakdown", {
            received: formatINR(summary.orderReceived),
            old: formatINR(summary.oldReceived),
            expense: formatINR(expenses?.total ?? 0),
            pending: formatINR(summary.pending),
          })}
        </p>
      </div>

      {/* Day's expense total — one tap through to the expense page */}
      <Link
        href="/expenses"
        className="mt-3 flex items-center justify-between rounded-xl border-2 border-stone-200 bg-white p-4 hover:border-orange-300 active:bg-orange-50"
      >
        <div>
          <p className="text-base font-semibold text-stone-500">{t("dashboard.dayExpense")}</p>
          <p className="mt-1 text-2xl font-extrabold text-stone-900">
            {expenses ? formatINR(expenses.total) : "—"}
          </p>
        </div>
        {isToday ? (
          <span className="rounded-xl bg-orange-600 px-4 py-2 text-lg font-bold text-white">
            {t("dashboard.addExpense")}
          </span>
        ) : null}
      </Link>

      {/* Old payments received this day — money for pre-app orders */}
      <Link
        href="/old-payments"
        className="mt-3 flex items-center justify-between rounded-xl border-2 border-stone-200 bg-white p-4 hover:border-orange-300 active:bg-orange-50"
      >
        <div>
          <p className="text-base font-semibold text-stone-500">{t("dashboard.dayOldPayments")}</p>
          <p className="mt-1 text-2xl font-extrabold text-green-700">
            {oldPayments ? formatINR(oldPayments.total) : "—"}
          </p>
        </div>
        {isToday ? (
          <span className="rounded-xl bg-orange-600 px-4 py-2 text-lg font-bold text-white">
            {t("dashboard.addOldPayment")}
          </span>
        ) : null}
      </Link>

      {/* Order list */}
      <div className="mt-6">
        <h2 className="mb-2 text-xl font-bold text-stone-800">{t("dashboard.title")}</h2>

        {loading ? (
          <div className="flex min-h-40 items-center justify-center rounded-xl border-2 border-stone-200 bg-white">
            <Loader2 className="size-10 animate-spin text-stone-400" />
          </div>
        ) : failed ? (
          <div className="rounded-xl border-2 border-stone-200 bg-white p-6 text-center">
            <p className="text-lg font-semibold text-stone-700">{t("dashboard.loadFailed")}</p>
            <button
              type="button"
              onClick={() => load(day)}
              className="mt-4 min-h-12 rounded-xl border-2 border-orange-600 px-6 text-lg font-bold text-orange-700 hover:bg-orange-50"
            >
              {t("common.retry")}
            </button>
          </div>
        ) : orders && orders.length > 0 ? (
          <ul className="space-y-3">
            {orders.map((order) => {
              const balance = Math.max(0, order.total_amount - order.amount_received);
              // Compact bahi-khata line: "रेत ×2 · जमुनिया" — only what exists
              const details = [
                order.material ? t(`material.${order.material}`) : null,
                order.quantity ? `×${order.quantity}` : null,
                order.village
              ].filter(Boolean).join(" · ");
              return (
                <li key={order.id}>
                  <button
                    type="button"
                    onClick={() => router.push(`/orders/${order.id}`)}
                    className="flex w-full items-center gap-3 rounded-xl border-2 border-stone-200 bg-white p-4 text-left hover:border-orange-300 active:bg-orange-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xl font-bold text-stone-900">
                        {t("dashboard.orderNo")} #{order.order_no}
                      </p>
                      <p className="truncate text-lg text-stone-600">
                        {order.customer?.name ?? "—"}
                        {order.customer?.phone ? ` · ${order.customer.phone}` : ""}
                      </p>
                      {details ? <p className="truncate text-base text-stone-500">{details}</p> : null}
                      <p className="mt-1 text-2xl font-extrabold text-stone-900">
                        {formatINR(order.total_amount)}
                        {balance > 0 ? (
                          <span className="ml-2 text-base font-semibold text-red-600">
                            {t("dashboard.balance")}: {formatINR(balance)}
                          </span>
                        ) : null}
                      </p>
                    </div>
                    <StatusBadge status={order.status} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rounded-xl border-2 border-dashed border-stone-300 bg-white p-8 text-center">
            <p className="text-xl font-bold text-stone-700">{t("dashboard.noOrders")}</p>
            <p className="mt-1 text-lg text-stone-500">{t("dashboard.noOrdersHint")}</p>
          </div>
        )}
      </div>
    </main>
  );
}

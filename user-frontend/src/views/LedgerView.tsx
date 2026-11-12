"use client";

// src/views/LedgerView.tsx
// Cash day-book (partner only): every money movement for the selected day
// in posted order — payment received, expense paid, old payment — each with
// the balance before/after it, so the running "money in hand" is always
// visible. Read-only; entries are created wherever money moves (orders,
// expenses, old payments).
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Loader2, Wallet } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { currentDay, formatINR, fullDayLabel, shiftDay } from "@/lib/format";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  cashTransactionsService,
  type CashTransaction,
} from "@/services/cashTransactions.service";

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

const TYPE_LABEL_KEYS: Record<CashTransaction["type"], string> = {
  order_payment: "ledger.typeOrderPayment",
  order_payment_reversal: "ledger.typeOrderReversal",
  expense: "ledger.typeExpense",
  old_payment: "ledger.typeOldPayment",
  manual_adjustment: "ledger.typeAdjustment"
};

export function LedgerView() {
  const { t, lang } = useLanguage();
  const router = useRouter();

  // Restore the browsed day from the URL when returning via back/forward
  const dayFromUrl = () => {
    const date = new URLSearchParams(window.location.search).get("date") ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= currentDay() ? date : currentDay();
  };

  const [day, setDayState] = useState(dayFromUrl);

  // Keep the URL in sync (replace — stepper taps are not history entries)
  const setDay = (next: string) => {
    setDayState(next);
    router.replace(next === currentDay() ? "/ledger" : `/ledger?date=${next}`, { scroll: false });
  };

  const [data, setData] = useState<Awaited<ReturnType<typeof cashTransactionsService.listByDay>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const isToday = day === currentDay();

  const load = useCallback(async (targetDay: string) => {
    setLoading(true);
    setFailed(false);
    try {
      setData(await cashTransactionsService.listByDay(targetDay));
    } catch {
      setData(null);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(day);
  }, [day, load]);

  const transactions = data?.transactions ?? [];

  return (
    <main className="mx-auto max-w-3xl px-4 py-4 sm:py-6">
      {/* Day stepper */}
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-white p-2 shadow-sm">
        <button
          type="button"
          onClick={() => setDay(shiftDay(day, -1))}
          className="flex size-12 items-center justify-center rounded-xl border-2 border-stone-300 text-stone-700 hover:bg-stone-100 active:bg-stone-200"
          aria-label={t("ledger.previousDay")}
        >
          <ChevronLeft className="size-6" />
        </button>

        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger
            className="flex min-h-12 flex-1 flex-col items-center justify-center rounded-xl border-2 border-stone-300 px-2 py-1 hover:bg-stone-100 active:bg-stone-200"
          >
            <span className="flex items-center gap-1.5 text-sm font-bold text-stone-900">
              <CalendarDays className="size-4 text-stone-500" />
              {fullDayLabel(day, lang)}
            </span>
            <span className="flex items-center gap-1 text-xs text-stone-500">
              <CalendarClock className="size-3" />
              {isToday ? t("ledger.today") : t("ledger.pickDay")}
            </span>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="center">
            <Calendar
              mode="single"
              selected={dayToDate(day)}
              defaultMonth={dayToDate(day)}
              disabled={{ after: dayToDate(currentDay()) }}
              onSelect={(date) => {
                if (date) {
                  setDay(dateToDay(date));
                  setCalendarOpen(false);
                }
              }}
            />
          </PopoverContent>
        </Popover>

        <button
          type="button"
          onClick={() => setDay(shiftDay(day, 1))}
          disabled={isToday}
          className="flex size-12 items-center justify-center rounded-xl border-2 border-stone-300 text-stone-700 hover:bg-stone-100 active:bg-stone-200 disabled:opacity-30"
          aria-label={t("ledger.nextDay")}
        >
          <ChevronRight className="size-6" />
        </button>
      </div>

      {/* Summary: money in / money out / balance in hand after the day */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <p className="text-xs font-semibold text-stone-500">{t("ledger.moneyIn")}</p>
          <p className="mt-1 truncate text-base font-bold text-green-700 sm:text-lg">
            {loading && data === null ? "…" : formatINR(data?.total_in ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-3 shadow-sm">
          <p className="text-xs font-semibold text-stone-500">{t("ledger.moneyOut")}</p>
          <p className="mt-1 truncate text-base font-bold text-red-700 sm:text-lg">
            {loading && data === null ? "…" : formatINR(data?.total_out ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border-2 border-orange-600 bg-orange-50 p-3 shadow-sm">
          <p className="flex items-center gap-1 text-xs font-semibold text-orange-700">
            <Wallet className="size-3.5" />
            {t("ledger.balanceInHand")}
          </p>
          <p className="mt-1 truncate text-base font-bold text-orange-800 sm:text-lg">
            {loading && data === null
              ? "…"
              : data?.balance_in_hand != null
                ? formatINR(data.balance_in_hand)
                : t("ledger.noEntries")}
          </p>
        </div>
      </div>

      {/* The day's entries with running balance */}
      <div className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm">
        {loading && data === null ? (
          <div className="flex items-center justify-center gap-2 p-8 text-stone-500">
            <Loader2 className="size-6 animate-spin" />
            <span className="text-sm font-semibold">{t("common.loading")}</span>
          </div>
        ) : failed ? (
          <div className="flex flex-col items-center gap-3 p-8">
            <p className="text-sm font-semibold text-stone-600">{t("ledger.loadFailed")}</p>
            <button
              type="button"
              onClick={() => load(day)}
              className="rounded-xl border-2 border-orange-600 px-4 py-2 text-sm font-bold text-orange-700 hover:bg-orange-50 active:bg-orange-100"
            >
              {t("common.retry")}
            </button>
          </div>
        ) : transactions.length === 0 ? (
          <p className="p-8 text-center text-sm font-semibold text-stone-500">
            {t("ledger.emptyDay")}
          </p>
        ) : (
          <ul className="divide-y-2 divide-stone-100">
            {transactions.map((txn) => {
              const isIn = txn.direction === "in";
              return (
                <li key={txn.id} className="flex items-center gap-3 p-3 sm:p-4">
                  <span
                    className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
                      isIn ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                    }`}
                  >
                    {isIn ? (
                      <ArrowDownLeft className="size-5" />
                    ) : (
                      <ArrowUpRight className="size-5" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-stone-900 sm:text-base">
                      {t(TYPE_LABEL_KEYS[txn.type])}
                    </p>
                    {txn.note ? (
                      <p className="truncate text-xs text-stone-500">{txn.note}</p>
                    ) : null}
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`text-sm font-bold sm:text-base ${
                        isIn ? "text-green-700" : "text-red-700"
                      }`}
                    >
                      {isIn ? "+" : "−"}
                      {formatINR(txn.amount)}
                    </p>
                    <p className="text-xs text-stone-500">
                      {t("ledger.balanceAfter")}:{" "}
                      <span className="font-semibold text-stone-700">
                        {formatINR(txn.balance_after)}
                      </span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="mt-3 px-1 text-xs text-stone-500">{t("ledger.footerNote")}</p>
    </main>
  );
}

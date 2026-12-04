"use client";

// src/views/OldPaymentsView.tsx
// Old-payment book: money received NOW for pre-app orders (the 10-year paper
// book) that were never entered in the system. Quick-entry form (payer name +
// amount) and the day's entries with a running total — no order, no customer.
// Styled to match ExpensesView. The selected day lives in the URL
// (?date=YYYY-MM-DD) so navigation away and back restores the day.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { currentDay, formatINR, fullDayLabel, shiftDay } from "@/lib/format";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { customersService, type CustomerSummary } from "@/services/customers.service";
import {
  oldPaymentsService,
  type DayOldPayments,
} from "@/services/oldPayments.service";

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

export function OldPaymentsView() {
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
    router.replace(next === currentDay() ? "/old-payments" : `/old-payments?date=${next}`, { scroll: false });
  };
  const [data, setData] = useState<DayOldPayments | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  // Quick-entry form state
  const [payerName, setPayerName] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [stepperCalendarOpen, setStepperCalendarOpen] = useState(false);
  const [customerMatches, setCustomerMatches] = useState<CustomerSummary[]>([]);
  const [checkingCustomers, setCheckingCustomers] = useState(false);
  const [customerLookupFailed, setCustomerLookupFailed] = useState(false);

  const isToday = day === currentDay();

  useEffect(() => {
    const query = payerName.trim();
    if (query.length < 2) {
      setCustomerMatches([]);
      setCheckingCustomers(false);
      setCustomerLookupFailed(false);
      return;
    }

    let cancelled = false;
    setCustomerMatches([]);
    setCheckingCustomers(true);
    setCustomerLookupFailed(false);
    const timeout = setTimeout(async () => {
      try {
        const result = await customersService.list(1, 10, query);
        if (!cancelled) {
          setCustomerMatches(result.items.filter((customer) => customer.total_pending > 0));
        }
      } catch {
        if (!cancelled) {
          setCustomerMatches([]);
          setCustomerLookupFailed(true);
        }
      } finally {
        if (!cancelled) setCheckingCustomers(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [payerName]);

  const load = useCallback(async (targetDay: string) => {
    setLoading(true);
    setFailed(false);
    try {
      setData(await oldPaymentsService.listByDay(targetDay));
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amount);
    if (!payerName.trim()) {
      setFormError(t("oldPayments.errorName"));
      return;
    }
    if (!(parsedAmount > 0)) {
      setFormError(t("oldPayments.errorAmount"));
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await oldPaymentsService.create({
        payer_name: payerName.trim(),
        amount: parsedAmount,
        note: note.trim() || undefined,
        // The page is already on the selected day — record it there
        date: day,
      });
      setPayerName("");
      setAmount("");
      setNote("");
      await load(day);
    } catch {
      setFormError(t("oldPayments.errorSave"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-16">
      {/* Day stepper — same control as the orders dashboard */}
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
          <Popover open={stepperCalendarOpen} onOpenChange={setStepperCalendarOpen}>
            <PopoverTrigger
              aria-label={t("oldPayments.date")}
              title={t("oldPayments.date")}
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
                    setStepperCalendarOpen(false);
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

      {/* Quick-entry form — payer name + amount is all that is needed */}
      <form
        onSubmit={submit}
        className="mt-4 rounded-xl border-2 border-stone-200 bg-white p-4"
      >
        <h2 className="text-xl font-bold text-stone-800">{t("oldPayments.addTitle")}</h2>
        <p className="mt-1 text-base text-stone-500">{t("oldPayments.addHint")}</p>

        {/* Ledger day — read-only display, changed only via the calendar
            (no manual typing); picking a day switches the whole page to it */}
        <div className="mt-3">
          <span id="old-payment-date-label" className="mb-1.5 block text-lg font-semibold text-stone-800">
            {t("oldPayments.date")}
          </span>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger
              aria-labelledby="old-payment-date-label"
              className="flex h-12 w-full items-center justify-between rounded-xl border-2 border-stone-300 bg-white px-4 text-lg font-bold text-stone-900 hover:bg-stone-50"
            >
              {fullDayLabel(day, lang)}
              <CalendarDays className="size-6 text-orange-700" />
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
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
        </div>

        <input
          type="text"
          value={payerName}
          onChange={(e) => setPayerName(e.target.value)}
          placeholder={t("oldPayments.payerName")}
          aria-label={t("oldPayments.payerName")}
          maxLength={100}
          className="mt-3 h-14 w-full rounded-xl border-2 border-stone-300 px-4 text-2xl font-extrabold text-stone-900 focus:border-orange-600 focus:outline-none"
        />

        {checkingCustomers ? (
          <p className="mt-2 text-base text-stone-500">{t("oldPayments.checkingOrders")}</p>
        ) : null}
        {customerLookupFailed ? (
          <p role="status" className="mt-2 text-base font-semibold text-amber-700">
            {t("oldPayments.checkOrdersFailed")}
          </p>
        ) : null}
        {customerMatches.length > 0 ? (
          <div className="mt-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-3" aria-live="polite">
            <p className="text-base font-bold text-amber-900">{t("oldPayments.existingOrdersTitle")}</p>
            <p className="mt-1 text-sm text-amber-900">{t("oldPayments.existingOrdersHint")}</p>
            <ul className="mt-2 space-y-2">
              {customerMatches.map((customer) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    onClick={() => router.push(`/customers/${customer.id}`)}
                    className="flex min-h-12 w-full items-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-left hover:bg-amber-100"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-stone-900">
                        {customer.name} · {customer.phone}
                      </span>
                      <span className="block text-sm font-semibold text-red-700">
                        {t("oldPayments.existingOrderPending", { amount: formatINR(customer.total_pending) })}
                      </span>
                    </span>
                    <ChevronRight className="size-6 shrink-0 text-amber-800" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <input
          type="tel"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
          placeholder={t("oldPayments.amount")}
          aria-label={t("oldPayments.amount")}
          className="mt-3 h-14 w-full rounded-xl border-2 border-stone-300 px-4 text-2xl font-extrabold text-stone-900 focus:border-orange-600 focus:outline-none"
        />

        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("oldPayments.notePlaceholder")}
          aria-label={t("oldPayments.note")}
          maxLength={500}
          className="mt-3 h-12 w-full rounded-xl border-2 border-stone-300 px-4 text-lg text-stone-900 focus:border-orange-600 focus:outline-none"
        />

        {formError ? <p className="mt-2 text-base font-semibold text-red-600">{formError}</p> : null}

        <button
          type="submit"
          disabled={saving}
          className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-xl font-extrabold text-white hover:bg-orange-700 active:bg-orange-800 disabled:opacity-60"
        >
          {saving ? <Loader2 className="size-6 animate-spin" /> : null}
          {saving ? t("oldPayments.saving") : t("oldPayments.save")}
        </button>
      </form>

      {/* Day total */}
      {data && data.old_payments.length > 0 ? (
        <div className="mt-4 rounded-xl border-2 border-stone-200 bg-white p-4">
          <p className="text-base font-semibold text-stone-500">{t("oldPayments.dayTotal")}</p>
          <p className="mt-1 text-3xl font-extrabold tracking-tight text-green-700">
            {formatINR(data.total)}
          </p>
        </div>
      ) : null}

      {/* Entry list */}
      <div className="mt-6">
        <h2 className="mb-2 text-xl font-bold text-stone-800">{t("oldPayments.title")}</h2>

        {loading ? (
          <div className="flex min-h-40 items-center justify-center rounded-xl border-2 border-stone-200 bg-white">
            <Loader2 className="size-10 animate-spin text-stone-400" />
          </div>
        ) : failed ? (
          <div className="rounded-xl border-2 border-stone-200 bg-white p-6 text-center">
            <p className="text-lg font-semibold text-stone-700">{t("oldPayments.loadFailed")}</p>
            <button
              type="button"
              onClick={() => load(day)}
              className="mt-4 min-h-12 rounded-xl border-2 border-orange-600 px-6 text-lg font-bold text-orange-700 hover:bg-orange-50"
            >
              {t("common.retry")}
            </button>
          </div>
        ) : data && data.old_payments.length > 0 ? (
          <ul className="space-y-3">
            {data.old_payments.map((payment) => (
              <li
                key={payment.id}
                className="flex items-center gap-3 rounded-xl border-2 border-stone-200 bg-white p-4"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-bold text-stone-900">{payment.payer_name}</p>
                  {payment.note ? (
                    <p className="truncate text-base text-stone-500">{payment.note}</p>
                  ) : null}
                  <p className="mt-1 text-2xl font-extrabold text-green-700">
                    {formatINR(payment.amount)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-xl border-2 border-dashed border-stone-300 bg-white p-8 text-center">
            <p className="text-xl font-bold text-stone-700">{t("oldPayments.noEntries")}</p>
            <p className="mt-1 text-lg text-stone-500">{t("oldPayments.noEntriesHint")}</p>
          </div>
        )}
      </div>
    </main>
  );
}

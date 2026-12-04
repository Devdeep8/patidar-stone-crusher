// src/services/cashTransactions/cashTransaction.handler.js
// The cash ledger service. CreateCashTransactionHandler is the ONLY way a
// money movement is written. Handlers that move money (order create with
// advance, order payment update, expense, old payment) call it via
// `await this.callHandler(CreateCashTransactionHandler, { ... })` — the
// callHandler from BaseHandler passes the caller's context through, so the
// ledger row runs inside the SAME request transaction (contextMiddleware(true))
// and commits or rolls back together with the business row.
//
// Running balance follows insertion order: balance_before is read from the
// latest existing row (row-locked so concurrent writes serialize) and
// balance_after = before ± amount. Rows are append-only — never updated or
// deleted; corrections are posted as reversal entries.
import db from '@src/db/models/index.js';
import { BaseHandler } from '@src/libs/base.handler.js';
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';
import { isValidDateString, todayInBusinessTimeZone } from '@src/helpers/time.helpers.js';

const { CashTransaction, Order, Customer } = db;

const NOTE_MAX_LENGTH = 500;
const AMOUNT_MAX = 9999999;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Optional real FK — order/customer ids come from the caller's already-loaded
// rows, but validate the shape so a caller bug fails loudly, not as a cryptic
// Postgres FK error.
const parseOptionalUuid = (value, field, traceId) => {
  if (value === undefined || value === null || value === '') return null;
  if (!UUID_PATTERN.test(value)) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field,
      message: `${field} must be a valid UUID`
    });
  }
  return value;
};

export class CreateCashTransactionHandler extends BaseHandler {
  /**
   * Append one money-movement entry to the cash ledger. Called via
   * callHandler from every write path where money moves in or out, inside
   * the caller's transaction.
   *
   * args:
   *   type        order_payment | order_payment_reversal | expense | old_payment | manual_adjustment
   *   direction   'in' | 'out'
   *   amount      positive number
   *   date        optional business day YYYY-MM-DD (defaults to today — the
   *               day the money is entered; an unpaid November order paid in
   *               December lands in December's ledger)
   *   refType     'order' | 'expense' | 'old_payment' | null
   *   refId       UUID of the source row
   *   order_id    optional UUID — real FK, order entries only
   *   customer_id optional UUID — real FK, the order's customer
   *   note        free text
   */
  async run () {
    const {
      type,
      direction,
      amount,
      date,
      ref_type: refType,
      ref_id: refId,
      order_id: orderId,
      customer_id: customerId,
      note
    } = this.args;
    const t = this.dbTransaction;

    const validOrderId = parseOptionalUuid(orderId, 'order_id', this.traceId);
    const validCustomerId = parseOptionalUuid(customerId, 'customer_id', this.traceId);

    const parsedAmount = Number(amount);
    if (!(parsedAmount > 0) || parsedAmount > AMOUNT_MAX) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'amount',
        message: `ledger amount must be greater than 0 and at most ${AMOUNT_MAX}`
      });
    }
    // Round to paisa — DECIMAL(12,2) columns
    const roundedAmount = Math.round(parsedAmount * 100) / 100;

    const transactionDate = date ?? todayInBusinessTimeZone();
    if (!isValidDateString(transactionDate)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'date',
        message: 'date must be a valid YYYY-MM-DD'
      });
    }

    // Latest row, row-locked so two concurrent payments serialize and the
    // balance chain never forks.
    const latest = await CashTransaction.findOne({
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      transaction: t,
      lock: t.LOCK.UPDATE
    });

    const balanceBefore = latest ? Number(latest.balance_after) : 0;
    const balanceAfter =
      Math.round((balanceBefore + (direction === 'in' ? roundedAmount : -roundedAmount)) * 100) / 100;

    const trimmedNote = String(note ?? '').trim();
    const validNote = trimmedNote ? trimmedNote.slice(0, NOTE_MAX_LENGTH) : null;

    return CashTransaction.create(
      {
        transaction_date: transactionDate,
        type,
        direction,
        amount: roundedAmount,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
        ref_type: refType ?? null,
        ref_id: refId ?? null,
        order_id: validOrderId,
        customer_id: validCustomerId,
        note: validNote,
        created_by: this.context?.userId ?? null
      },
      { transaction: t }
    );
  }
}

export class ListCashTransactionsHandler extends BaseHandler {
  /**
   * Day-book: all ledger entries for one business day (defaults to today)
   * in posted order with the running balance, plus day totals and the
   * closing balance in hand.
   */
  async run () {
    const { date } = this.args;
    const day = date ?? todayInBusinessTimeZone();
    if (!isValidDateString(day) || day > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'date must be a valid YYYY-MM-DD and cannot be in the future'
      });
    }

    const transactions = await CashTransaction.findAll({
      where: { transaction_date: day },
      include: [
        // Flattened by toJSON into order_no / customer_name — the day-book
        // table shows "which order, which customer" for every entry
        { model: Order, as: 'order', attributes: ['id', 'order_no'] },
        { model: Customer, as: 'customer', attributes: ['id', 'name'] }
      ],
      order: [['created_at', 'ASC'], ['id', 'ASC']]
    });

    const totalIn = transactions
      .filter((txn) => txn.direction === 'in')
      .reduce((sum, txn) => sum + Number(txn.amount), 0);
    const totalOut = transactions
      .filter((txn) => txn.direction === 'out')
      .reduce((sum, txn) => sum + Number(txn.amount), 0);

    return {
      date: day,
      total_in: Math.round(totalIn * 100) / 100,
      total_out: Math.round(totalOut * 100) / 100,
      // Balance in hand at the end of this day's last entry
      balance_in_hand: transactions.length
        ? Number(transactions[transactions.length - 1].balance_after)
        : null,
      transactions
    };
  }
}

export class GetCashBalanceHandler extends BaseHandler {
  /**
   * Dashboard "money in hand" — current running balance, plus today's
   * in/out totals.
   */
  async run () {
    const today = todayInBusinessTimeZone();

    const latest = await CashTransaction.findOne({
      order: [['created_at', 'DESC'], ['id', 'DESC']]
    });

    const todays = await CashTransaction.findAll({
      where: { transaction_date: today },
      attributes: ['direction', 'amount']
    });

    const totalIn = todays
      .filter((txn) => txn.direction === 'in')
      .reduce((sum, txn) => sum + Number(txn.amount), 0);
    const totalOut = todays
      .filter((txn) => txn.direction === 'out')
      .reduce((sum, txn) => sum + Number(txn.amount), 0);

    return {
      date: today,
      balance_in_hand: latest ? Number(latest.balance_after) : 0,
      today_total_in: Math.round(totalIn * 100) / 100,
      today_total_out: Math.round(totalOut * 100) / 100
    };
  }
}

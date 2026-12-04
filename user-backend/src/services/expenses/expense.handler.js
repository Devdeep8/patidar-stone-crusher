// src/services/expenses/expense.handler.js
import db from '@src/db/models/index.js';
import { BaseHandler } from '@src/libs/base.handler.js';
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';
import { emitEvent } from '@src/events/event.bus.js';
import { EVENTS } from '@src/events/event.types.js';
import { EXPENSE_CATEGORIES } from '@src/db/models/expense.model.js';
import { isValidDateString, todayInBusinessTimeZone } from '@src/helpers/time.helpers.js';
import { CreateCashTransactionHandler } from '@src/services/cashTransactions/cashTransaction.handler.js';

const auditActor = (context) => ({
  actorId: context?.userId ?? null,
  actorType: context?.user ? 'user' : 'system',
  actorEmail: context?.user?.email ?? null
});

const { Expense, CashTransaction } = db;

const AMOUNT_MAX = 9999999;
const NOTE_MAX_LENGTH = 500;

// --- expense field rules — owned here, not by the route schema ---
const assertValidCategory = (category, traceId) => {
  if (!EXPENSE_CATEGORIES.includes(category)) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field: 'category',
      message: `category must be one of: ${EXPENSE_CATEGORIES.join(', ')}`
    });
  }
};

const assertValidAmount = (amount, traceId) => {
  const parsed = Number(amount);
  if (!(parsed > 0) || parsed > AMOUNT_MAX) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field: 'amount',
      message: `amount must be a number greater than 0 and at most ${AMOUNT_MAX}`
    });
  }
  return parsed;
};

const parseOptionalText = (value, field, maxLength, traceId) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field,
      message: `${field} must be at most ${maxLength} characters`
    });
  }
  return trimmed;
};

export class CreateExpenseHandler extends BaseHandler {
  /**
   * Record one expense entry for a business-local day (defaults to today;
   * back-dating is allowed for yesterday's diesel etc., the future is not).
   * Runs inside the request transaction started by contextMiddleware(true).
   */
  async run () {
    const { category, amount, note, date } = this.args;
    const t = this.dbTransaction;

    assertValidCategory(category, this.traceId);
    const validAmount = assertValidAmount(amount, this.traceId);
    const validNote = parseOptionalText(note, 'note', NOTE_MAX_LENGTH, this.traceId);

    const expenseDate = date ?? todayInBusinessTimeZone();
    if (!isValidDateString(expenseDate)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'date',
        message: 'date must be a valid YYYY-MM-DD'
      });
    }
    if (expenseDate > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'date',
        message: 'date cannot be in the future'
      });
    }

    const expense = await Expense.create(
      {
        expense_date: expenseDate,
        category,
        amount: validAmount,
        note: validNote,
        created_by: this.context?.userId ?? null
      },
      { transaction: t }
    );

    emitEvent(EVENTS.ENTITY_CREATED, {
      ...auditActor(this.context),
      entity: 'expense',
      entityId: expense.id,
      after: expense.toJSON()
    }, this.context);

    // Cash ledger: money left the cash box on the expense's business day
    await this.callHandler(CreateCashTransactionHandler, {
      type: 'expense',
      direction: 'out',
      amount: validAmount,
      date: expenseDate,
      ref_type: 'expense',
      ref_id: expense.id,
      note: `Expense (${category})`
    });

    return expense;
  }
}

export class ListExpensesHandler extends BaseHandler {
  /**
   * All expense entries for one business-local day (defaults to today),
   * newest first, plus a day total — the dashboard/expense page shape.
   */
  async run () {
    const { date } = this.args;
    const expenseDate = date ?? todayInBusinessTimeZone();
    if (!isValidDateString(expenseDate) || expenseDate > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'date must be a valid YYYY-MM-DD and cannot be in the future'
      });
    }

    const expenses = await Expense.findAll({
      where: { expense_date: expenseDate },
      order: [['created_at', 'DESC']]
    });
    const reversedIds = expenses.length
      ? new Set((await CashTransaction.findAll({
          attributes: ['ref_id'],
          where: {
            type: 'expense_reversal',
            ref_type: 'expense',
            ref_id: { [db.Sequelize.Op.in]: expenses.map((expense) => expense.id) }
          }
        })).map((transaction) => transaction.ref_id))
      : new Set();
    const total = expenses.reduce(
      (sum, expense) => sum + (reversedIds.has(expense.id) ? 0 : Number(expense.amount)),
      0
    );

    return {
      date: expenseDate,
      total,
      expenses: expenses.map((expense) => ({
        ...expense.toJSON(),
        is_reversed: reversedIds.has(expense.id)
      }))
    };
  }
}

export class DeleteExpenseHandler extends BaseHandler {
  /**
   * Remove an expense entry without changing its historical cash-ledger row.
   */
  async run () {
    const { id } = this.args;
    const t = this.dbTransaction;

    // Row-locked so concurrent deletes cannot remove the same entry twice.
    const expense = await Expense.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!expense) {
      throw new AppError(Errors.NOT_FOUND, {
        traceId: this.traceId,
        message: 'Expense not found'
      });
    }

    const before = expense.toJSON();

    await expense.destroy({ transaction: t });

    emitEvent(EVENTS.ENTITY_DELETED, {
      ...auditActor(this.context),
      entity: 'expense',
      entityId: expense.id,
      before
    }, this.context);

    return { id: expense.id, deleted: true };
  }
}

export class ReverseExpenseHandler extends BaseHandler {
  /**
   * Offset an expense without removing its permanent record or ledger row.
   * The expense row is locked so concurrent requests cannot reverse it twice.
   */
  async run () {
    const t = this.dbTransaction;
    const expense = await Expense.findByPk(this.args.id, {
      transaction: t,
      lock: t.LOCK.UPDATE
    });
    if (!expense) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Expense not found' });
    }

    const existingReversal = await CashTransaction.findOne({
      where: {
        type: 'expense_reversal',
        ref_type: 'expense',
        ref_id: expense.id
      },
      transaction: t
    });
    if (existingReversal) {
      throw new AppError(Errors.CONFLICT, {
        traceId: this.traceId,
        message: 'This expense has already been reversed'
      });
    }

    const reversal = await this.callHandler(CreateCashTransactionHandler, {
      type: 'expense_reversal',
      direction: 'in',
      amount: Number(expense.amount),
      ref_type: 'expense',
      ref_id: expense.id,
      note: `Reversal for expense ${expense.id} (${expense.category}, ${expense.expense_date})`
    });

    emitEvent(EVENTS.ENTITY_CREATED, {
      ...auditActor(this.context),
      entity: 'expense_reversal',
      entityId: reversal.id,
      after: {
        expense_id: expense.id,
        cash_transaction: reversal.toJSON()
      }
    }, this.context);

    return { expense, reversal };
  }
}

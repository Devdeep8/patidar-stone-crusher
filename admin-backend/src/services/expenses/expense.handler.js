import { BaseHandler } from '@src/libs/base.handler.js';
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';
import { emitEvent } from '@src/events/event.bus.js';
import { EVENTS } from '@src/events/event.types.js';
import { isValidDateString, todayInBusinessTimeZone } from '@src/helpers/time.helpers.js';

const assertCanManageExpenses = (context, traceId) => {
  if (!['admin', 'super_admin'].includes(context?.admin?.role)) {
    throw new AppError(Errors.FORBIDDEN, {
      traceId,
      message: 'Only admins can manage expenses'
    });
  }
};

const auditActor = (context) => ({
  actorId: context?.adminId ?? null,
  actorType: context?.admin ? 'admin_user' : null,
  actorEmail: context?.admin?.email ?? null
});

export class ListExpensesHandler extends BaseHandler {
  async run() {
    assertCanManageExpenses(this.context, this.traceId);

    const { Expense } = this.context.models;
    const date = this.args.date ?? todayInBusinessTimeZone();
    if (!isValidDateString(date) || date > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'date must be a valid YYYY-MM-DD and cannot be in the future'
      });
    }

    const expenses = await Expense.findAll({
      where: { expense_date: date },
      order: [['created_at', 'DESC']]
    });
    return {
      date,
      total: Math.round(expenses.reduce((sum, expense) => sum + Number(expense.amount), 0) * 100) / 100,
      expenses
    };
  }
}

export class DeleteExpenseHandler extends BaseHandler {
  async run() {
    assertCanManageExpenses(this.context, this.traceId);

    const { Expense, CashTransaction } = this.context.models;
    const { id } = this.args;
    const transaction = this.dbTransaction;
    if (!transaction) {
      throw new AppError(Errors.INTERNAL_ERROR, {
        traceId: this.traceId,
        message: 'Expense deletion requires a database transaction'
      });
    }

    const expense = await Expense.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!expense) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Expense not found' });
    }

    const originalLedgerEntry = await CashTransaction.findOne({
      where: {
        ref_type: 'expense',
        ref_id: expense.id,
        type: 'expense',
        direction: 'out'
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!originalLedgerEntry) {
      throw new AppError(Errors.CONFLICT, {
        traceId: this.traceId,
        message: 'The original ledger entry was not found; expense was not deleted'
      });
    }

    const latest = await CashTransaction.findOne({
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const balanceBefore = latest ? Number(latest.balance_after) : 0;
    const amount = Number(originalLedgerEntry.amount);
    const balanceAfter = Math.round((balanceBefore + amount) * 100) / 100;
    const before = expense.toJSON();

    await CashTransaction.create({
      transaction_date: todayInBusinessTimeZone(),
      type: 'expense_reversal',
      direction: 'in',
      amount,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      ref_type: 'expense',
      ref_id: expense.id,
      note: `Admin deleted expense (${expense.category})`,
      created_by: this.context.adminId
    }, { transaction });

    await expense.destroy({ transaction });

    emitEvent(EVENTS.ENTITY_DELETED, {
      ...auditActor(this.context),
      entity: 'expense',
      entityId: expense.id,
      before
    }, this.context);

    return { id: expense.id, deleted: true };
  }
}

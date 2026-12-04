import { BaseHandler } from '@src/libs/base.handler.js';
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';
import { emitEvent } from '@src/events/event.bus.js';
import { EVENTS } from '@src/events/event.types.js';
import { isValidDateString, todayInBusinessTimeZone } from '@src/helpers/time.helpers.js';

const assertCanManageOldPayments = (context, traceId) => {
  if (!['admin', 'super_admin'].includes(context?.admin?.role)) {
    throw new AppError(Errors.FORBIDDEN, {
      traceId,
      message: 'Only admins can manage old payments'
    });
  }
};

const auditActor = (context) => ({
  actorId: context?.adminId ?? null,
  actorType: context?.admin ? 'admin_user' : null,
  actorEmail: context?.admin?.email ?? null
});

export class ListOldPaymentsHandler extends BaseHandler {
  async run() {
    assertCanManageOldPayments(this.context, this.traceId);

    const { OldPayment } = this.context.models;
    const date = this.args.date ?? todayInBusinessTimeZone();
    if (!isValidDateString(date) || date > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'date must be a valid YYYY-MM-DD and cannot be in the future'
      });
    }

    const oldPayments = await OldPayment.findAll({
      where: { payment_date: date },
      order: [['created_at', 'DESC']]
    });
    return {
      date,
      total: Math.round(oldPayments.reduce((sum, payment) => sum + Number(payment.amount), 0) * 100) / 100,
      old_payments: oldPayments
    };
  }
}

export class UpdateOldPaymentAmountHandler extends BaseHandler {
  async run() {
    assertCanManageOldPayments(this.context, this.traceId);

    const { OldPayment, CashTransaction } = this.context.models;
    const { id } = this.args;
    const parsedAmount = Number(this.args.amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 9999999) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'amount',
        message: 'amount must be greater than 0 and at most 9999999'
      });
    }
    const amount = Math.round(parsedAmount * 100) / 100;
    const transaction = this.dbTransaction;
    if (!transaction) {
      throw new AppError(Errors.INTERNAL_ERROR, {
        traceId: this.traceId,
        message: 'Old payment amount updates require a database transaction'
      });
    }

    const oldPayment = await OldPayment.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!oldPayment) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Old payment not found' });
    }

    const originalLedgerEntry = await CashTransaction.findOne({
      where: {
        ref_type: 'old_payment',
        ref_id: oldPayment.id,
        type: 'old_payment',
        direction: 'in'
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!originalLedgerEntry) {
      throw new AppError(Errors.CONFLICT, {
        traceId: this.traceId,
        message: 'The original ledger entry was not found; old payment was not updated'
      });
    }

    const previousAmount = Number(oldPayment.amount);
    const delta = Math.round((amount - previousAmount) * 100) / 100;
    if (delta === 0) return oldPayment;

    const latest = await CashTransaction.findOne({
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const balanceBefore = latest ? Number(latest.balance_after) : 0;
    const direction = delta > 0 ? 'in' : 'out';
    const adjustmentAmount = Math.abs(delta);
    const balanceAfter = Math.round(
      (balanceBefore + (direction === 'in' ? adjustmentAmount : -adjustmentAmount)) * 100
    ) / 100;
    const before = oldPayment.toJSON();

    oldPayment.amount = amount;
    await oldPayment.save({ transaction });

    await CashTransaction.create({
      transaction_date: todayInBusinessTimeZone(),
      type: delta > 0 ? 'old_payment' : 'old_payment_reversal',
      direction,
      amount: adjustmentAmount,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      ref_type: 'old_payment',
      ref_id: oldPayment.id,
      note: `Admin corrected old payment from ${oldPayment.payer_name}: ${amount.toFixed(2)} (was ${previousAmount.toFixed(2)})`,
      created_by: this.context.adminId
    }, { transaction });

    emitEvent(EVENTS.ENTITY_UPDATED, {
      ...auditActor(this.context),
      entity: 'old_payment',
      entityId: oldPayment.id,
      before,
      after: oldPayment.toJSON()
    }, this.context);

    return oldPayment;
  }
}

export class DeleteOldPaymentHandler extends BaseHandler {
  async run() {
    assertCanManageOldPayments(this.context, this.traceId);

    const { OldPayment, CashTransaction } = this.context.models;
    const { id } = this.args;
    const transaction = this.dbTransaction;
    if (!transaction) {
      throw new AppError(Errors.INTERNAL_ERROR, {
        traceId: this.traceId,
        message: 'Old payment deletion requires a database transaction'
      });
    }

    const oldPayment = await OldPayment.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!oldPayment) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Old payment not found' });
    }

    const originalLedgerEntry = await CashTransaction.findOne({
      where: {
        ref_type: 'old_payment',
        ref_id: oldPayment.id,
        type: 'old_payment',
        direction: 'in'
      },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!originalLedgerEntry) {
      throw new AppError(Errors.CONFLICT, {
        traceId: this.traceId,
        message: 'The original ledger entry was not found; old payment was not deleted'
      });
    }

    const latest = await CashTransaction.findOne({
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const balanceBefore = latest ? Number(latest.balance_after) : 0;
    // The payment row is the current amount after any admin corrections.
    const amount = Number(oldPayment.amount);
    const balanceAfter = Math.round((balanceBefore - amount) * 100) / 100;
    const before = oldPayment.toJSON();

    await CashTransaction.create({
      transaction_date: todayInBusinessTimeZone(),
      type: 'old_payment_reversal',
      direction: 'out',
      amount,
      balance_before: balanceBefore,
      balance_after: balanceAfter,
      ref_type: 'old_payment',
      ref_id: oldPayment.id,
      note: `Admin deleted old payment from ${oldPayment.payer_name}`,
      created_by: this.context.adminId
    }, { transaction });

    await oldPayment.destroy({ transaction });

    emitEvent(EVENTS.ENTITY_DELETED, {
      ...auditActor(this.context),
      entity: 'old_payment',
      entityId: oldPayment.id,
      before
    }, this.context);

    return { id: oldPayment.id, deleted: true };
  }
}

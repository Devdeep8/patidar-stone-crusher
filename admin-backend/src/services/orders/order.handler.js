import { Op } from 'sequelize';
import { BaseHandler } from '@src/libs/base.handler.js';
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';
import { emitEvent } from '@src/events/event.bus.js';
import { EVENTS } from '@src/events/event.types.js';

const assertCanCorrectOrders = (context, traceId) => {
  if (!['admin', 'super_admin'].includes(context?.admin?.role)) {
    throw new AppError(Errors.FORBIDDEN, {
      traceId,
      message: 'Only admins can correct order amounts'
    });
  }
};

const auditActor = (context) => ({
  actorId: context?.adminId ?? null,
  actorType: context?.admin ? 'admin_user' : null,
  actorEmail: context?.admin?.email ?? null
});

const businessDate = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

export class ListOrdersHandler extends BaseHandler {
  async run() {
    assertCanCorrectOrders(this.context, this.traceId);
    const { Order, Customer } = this.context.models;
    const { page = 1, limit = 20, q } = this.args;
    const where = {};
    const include = [{
      model: Customer,
      as: 'customer',
      attributes: ['id', 'name', 'phone'],
      required: false
    }];

    if (q) {
      const query = String(q).trim();
      if (query) {
        const orderNo = Number(query.replace(/^#/, ''));
        const customer = {
          model: Customer,
          as: 'customer',
          attributes: ['id', 'name', 'phone'],
          required: true,
          where: {
            [Op.or]: [
              { name: { [Op.iLike]: `%${query}%` } },
              { phone: { [Op.iLike]: `%${query}%` } }
            ]
          }
        };
        if (Number.isInteger(orderNo) && orderNo > 0) {
          where[Op.or] = [{ order_no: orderNo }];
          customer.required = false;
          include[0] = customer;
          where[Op.or].push({ '$customer.name$': { [Op.iLike]: `%${query}%` } });
          where[Op.or].push({ '$customer.phone$': { [Op.iLike]: `%${query}%` } });
        } else {
          include[0] = customer;
        }
      }
    }

    const { rows, count } = await Order.findAndCountAll({
      where,
      include,
      distinct: true,
      limit,
      offset: (page - 1) * limit,
      order: [['created_at', 'DESC']]
    });

    return {
      items: rows,
      pagination: {
        page,
        limit,
        totalItems: count,
        totalPages: Math.ceil(count / limit)
      }
    };
  }
}

export class CorrectOrderAmountsHandler extends BaseHandler {
  async run() {
    assertCanCorrectOrders(this.context, this.traceId);

    const { Order, Customer, CashTransaction } = this.context.models;
    const { id, total_amount: totalAmount, amount_received: amountReceived } = this.args;
    const transaction = this.dbTransaction;
    if (!transaction) {
      throw new AppError(Errors.INTERNAL_ERROR, {
        traceId: this.traceId,
        message: 'Order corrections require a database transaction'
      });
    }
    const hasTotal = totalAmount !== undefined;
    const hasReceived = amountReceived !== undefined;

    const order = await Order.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!order) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Order not found' });
    }

    const before = order.toJSON();
    const previousTotal = Number(before.total_amount);
    const previousReceived = Number(before.amount_received);
    const newTotal = hasTotal ? Number(totalAmount) : previousTotal;
    const newReceived = hasReceived ? Number(amountReceived) : previousReceived;
    const amountMax = 9999999;

    if (!Number.isFinite(newTotal) || newTotal <= 0 || newTotal > amountMax) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'total_amount',
        message: `total_amount must be greater than 0 and at most ${amountMax}`
      });
    }
    if (!Number.isFinite(newReceived) || newReceived < 0 || newReceived > amountMax) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'amount_received',
        message: `amount_received must be between 0 and ${amountMax}`
      });
    }
    if (newReceived > newTotal) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'amount_received cannot exceed total_amount'
      });
    }

    const roundedTotal = Math.round(newTotal * 100) / 100;
    const roundedReceived = Math.round(newReceived * 100) / 100;
    const changedFields = [];
    if (roundedTotal !== previousTotal) {
      order.total_amount = roundedTotal;
      changedFields.push('total_amount');
    }
    if (roundedReceived !== previousReceived) {
      order.amount_received = roundedReceived;
      changedFields.push('amount_received');
    }

    if (!changedFields.length) {
      await order.reload({
        include: [{ model: Customer, as: 'customer' }],
        transaction
      });
      return order;
    }

    await order.save({ fields: changedFields, transaction });

    const delta = Math.round((roundedReceived - previousReceived) * 100) / 100;
    if (delta !== 0) {
      const latest = await CashTransaction.findOne({
        order: [['created_at', 'DESC'], ['id', 'DESC']],
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      const balanceBefore = latest ? Number(latest.balance_after) : 0;
      const direction = delta > 0 ? 'in' : 'out';
      const amount = Math.abs(delta);
      const balanceAfter = Math.round((balanceBefore + (direction === 'in' ? amount : -amount)) * 100) / 100;
      const changeDescription = `received ${roundedReceived} (was ${previousReceived})`;

      await CashTransaction.create({
        transaction_date: businessDate(),
        type: delta > 0 ? 'order_payment' : 'order_payment_reversal',
        direction,
        amount,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
        ref_type: 'order',
        ref_id: order.id,
        orderId: order.id,
        customerId: order.customerId ?? before.customer_id,
        note: `Admin correction for order #${order.order_no}: ${changeDescription}`,
        created_by: this.context.adminId
      }, { transaction });
    }

    emitEvent(EVENTS.ENTITY_UPDATED, {
      ...auditActor(this.context),
      entity: 'order',
      entityId: order.id,
      before,
      after: order.toJSON()
    }, this.context);

    await order.reload({
      include: [{ model: Customer, as: 'customer' }],
      transaction
    });
    return order;
  }
}

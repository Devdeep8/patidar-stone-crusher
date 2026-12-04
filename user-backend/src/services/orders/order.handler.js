// src/services/orders/order.handler.js
import db from '@src/db/models/index.js';
import { BaseHandler } from '@src/libs/base.handler.js';
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';
import { emitEvent } from '@src/events/event.bus.js';
import { EVENTS } from '@src/events/event.types.js';
import {
  isValidDateString,
  todayInBusinessTimeZone
} from '@src/helpers/time.helpers.js';
import { CreateCashTransactionHandler } from '@src/services/cashTransactions/cashTransaction.handler.js';

// Audit snapshot of the acting user (orders are a user-backend write path)
const auditActor = (context) => ({
  actorId: context?.userId ?? null,
  actorType: context?.user ? 'user' : 'system',
  actorEmail: context?.user?.email ?? null
});

const { Order, Customer } = db;

// Human-readable order numbers start here; existing lower numbers are preserved.
const FIRST_ORDER_NO = 1010;
const ORDER_NO_RETRIES = 3; // guards the max+1 sequence against concurrent creates
const PHONE_PATTERN = /^[0-9]{10}$/; // Indian mobile numbers, no country code

// --- bahi-khata field rules — owned here, not by the route schema ---
const MATERIALS = ['ret', 'gitti', 'both'];
const PAYMENT_TYPES = ['nagad', 'udhaar', 'online']; // informational only — never affects derived status
const VILLAGE_MIN_LENGTH = 2;
const VILLAGE_MAX_LENGTH = 100;
const QUANTITY_MIN = 1;
const QUANTITY_MAX = 999;
const RATE_MAX = 9999999;
const TOTAL_AMOUNT_MAX = 9999999999.99;
const GRADE_MAX_LENGTH = 50;
const NOTE_MAX_LENGTH = 500;

const findOrderWithCustomer = (id, transaction) =>
  Order.findByPk(id, {
    include: [{ model: Customer, as: 'customer' }],
    transaction
  });

// Strict 10-digit phone — raised from the service so the rule is owned here,
// not by the route schema.
const assertValidPhone = (phone, traceId) => {
  if (!PHONE_PATTERN.test(phone || '')) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field: 'phone',
      message: 'Phone number must be exactly 10 digits'
    });
  }
};

// Required village, trimmed to a sane length
const assertValidVillage = (village, traceId) => {
  const trimmed = String(village ?? '').trim();
  if (trimmed.length < VILLAGE_MIN_LENGTH || trimmed.length > VILLAGE_MAX_LENGTH) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field: 'village',
      message: `Village must be ${VILLAGE_MIN_LENGTH}-${VILLAGE_MAX_LENGTH} characters`
    });
  }
  return trimmed;
};

const assertOneOf = (field, value, allowed, traceId) => {
  if (!allowed.includes(value)) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field,
      message: `${field} must be one of: ${allowed.join(', ')}`
    });
  }
};

// Whole trolleys only
const assertValidQuantity = (quantity, traceId) => {
  const parsed = Number(quantity);
  if (!Number.isInteger(parsed) || parsed < QUANTITY_MIN || parsed > QUANTITY_MAX) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field: 'quantity',
      message: `Quantity must be a whole number between ${QUANTITY_MIN} and ${QUANTITY_MAX}`
    });
  }
  return parsed;
};

// Optional free-text fields: trimmed, or null when empty/absent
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

// Optional ₹ per trolley — null when empty/absent
const parseRate = (rate, traceId) => {
  if (rate === undefined || rate === null || rate === '') return null;
  const parsed = Number(rate);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > RATE_MAX) {
    throw new AppError(Errors.INVALID_INPUT, {
      traceId,
      field: 'rate',
      message: `Rate must be a number between 0 and ${RATE_MAX}`
    });
  }
  return parsed;
};

export class CreateOrderHandler extends BaseHandler {
  /**
   * Create an order for the customer with the given phone, creating the
   * customer on first contact. Runs inside the request transaction started
   * by contextMiddleware(true) — customer find-or-create + order create
   * commit or roll back together.
   *
   * Bahi-khata fields: village/material/quantity/payment_type are required;
   * grade, rate and note are optional. total_amount is optional — when
   * omitted it is computed as quantity × rate; an explicit total overrides
   * (mixed loads etc.). Status is never stored — always derived.
   */
  async run () {
    const {
      phone,
      name,
      total_amount: explicitTotal,
      amount_received: amountReceived = 0
    } = this.args;
    const t = this.dbTransaction;

    // Strict 10-digit phone, enforced in the service
    assertValidPhone(phone, this.traceId);

    // Optional ledger day — defaults to today; past days allowed (back-dating
    // a yesterday order), future days never.
    const orderDate = this.args.date ?? todayInBusinessTimeZone();
    if (!isValidDateString(orderDate)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'date',
        message: 'date must be a valid YYYY-MM-DD'
      });
    }
    if (orderDate > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'date',
        message: 'date cannot be in the future'
      });
    }

    // Required bahi-khata fields
    const village = assertValidVillage(this.args.village, this.traceId);
    assertOneOf('material', this.args.material, MATERIALS, this.traceId);
    assertOneOf('payment_type', this.args.payment_type, PAYMENT_TYPES, this.traceId);
    const quantity = assertValidQuantity(this.args.quantity, this.traceId);

    // Optional bahi-khata fields
    const rate = parseRate(this.args.rate, this.traceId);
    const grade = parseOptionalText(this.args.grade, 'grade', GRADE_MAX_LENGTH, this.traceId);
    const note = parseOptionalText(this.args.note, 'note', NOTE_MAX_LENGTH, this.traceId);

    // Total: explicit override wins; otherwise quantity × rate
    let totalAmount;
    if (explicitTotal !== undefined && explicitTotal !== null) {
      totalAmount = Number(explicitTotal);
    } else {
      if (rate === null) {
        throw new AppError(Errors.INVALID_INPUT, {
          traceId: this.traceId,
          field: 'total_amount',
          message: 'total_amount is required when rate is missing'
        });
      }
      totalAmount = Number((quantity * rate).toFixed(2));
    }
    if (!(totalAmount > 0)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'total_amount',
        message: 'total_amount must be greater than 0'
      });
    }

    if (Number(amountReceived) > Number(totalAmount)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'amount_received cannot exceed total_amount'
      });
    }

    // Find-or-create the customer by phone (phone is the dedup key).
    // An existing customer's name is IMMUTABLE — a different name submitted
    // with a known phone is silently ignored (the form locks the field).
    let customer = await Customer.findOne({ where: { phone }, transaction: t });
    if (!customer) {
      customer = await Customer.create({ phone, name }, { transaction: t });
    }

    // order_no = last + 1; retry on the (rare) unique-collision from
    // concurrent creates.
    let order;
    for (let attempt = 0; attempt < ORDER_NO_RETRIES; attempt++) {
      const maxNo = await Order.max('order_no', { transaction: t });
      const nextNo = Math.max(maxNo ?? FIRST_ORDER_NO - 1, FIRST_ORDER_NO - 1) + 1;
      try {
        order = await Order.create(
          {
            order_no: nextNo,
            order_date: orderDate,
            customer_id: customer.id,
            total_amount: totalAmount,
            amount_received: amountReceived,
            village,
            material: this.args.material,
            grade,
            quantity,
            rate,
            payment_type: this.args.payment_type,
            note
          },
          { transaction: t }
        );
        break;
      } catch (error) {
        const isUniqueCollision = error?.name === 'SequelizeUniqueConstraintError';
        if (!isUniqueCollision || attempt === ORDER_NO_RETRIES - 1) throw error;
      }
    }

    emitEvent(EVENTS.ENTITY_CREATED, {
      ...auditActor(this.context),
      entity: 'order',
      entityId: order.id,
      after: order.toJSON()
    }, this.context);

    // Cash ledger: an advance at creation is money in hand TODAY (payment
    // day = today, even for a back-dated order — money arrived now).
    if (Number(amountReceived) > 0) {
      await this.callHandler(CreateCashTransactionHandler, {
        type: 'order_payment',
        direction: 'in',
        amount: Number(amountReceived),
        ref_type: 'order',
        ref_id: order.id,
        order_id: order.id,
        customer_id: customer.id,
        note: `Order #${order.order_no} advance`
      });
    }

    // Reload with the customer joined so the response matches the list shape
    return findOrderWithCustomer(order.id, t);
  }
}

export class ListOrdersHandler extends BaseHandler {
  /**
   * Orders belonging to the given calendar day (YYYY-MM-DD, defaults to
   * today) — matched on order_date, so back-dated orders appear on their
   * ledger day — newest first, with the customer joined for the dashboard.
   */
  async run () {
    const { date } = this.args;
    if (!isValidDateString(date)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'date must be a valid YYYY-MM-DD'
      });
    }
    // Orders cannot exist in the future — block browsing beyond today
    if (date > todayInBusinessTimeZone()) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'date cannot be in the future'
      });
    }

    return Order.findAll({
      where: { order_date: date },
      include: [{ model: Customer, as: 'customer' }],
      order: [['order_no', 'DESC']]
    });
  }
}

export class GetOrderHandler extends BaseHandler {
  async run () {
    const order = await findOrderWithCustomer(this.args.id, this.dbTransaction);
    if (!order) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Order not found' });
    }
    return order;
  }
}

export class UpdateOrderReceivedHandler extends BaseHandler {
  /**
   * Record a payment collected by staff. Staff may add a new receipt but
   * cannot rewrite prior receipts or change the order total; those
   * corrections are reserved for the admin backend.
   */
  async run () {
    const { id, amount_received: amountReceived } = this.args;
    const t = this.dbTransaction;

    const order = await Order.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!order) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Order not found' });
    }

    const previousOrder = order.toJSON();
    const previousTotal = Number(previousOrder.total_amount);
    const previousReceived = Number(previousOrder.amount_received);
    const parsedReceived = Number(amountReceived);
    if (!Number.isFinite(parsedReceived)) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'amount_received',
        message: 'amount_received must be a valid number'
      });
    }
    const newReceived = Math.round(parsedReceived * 100) / 100;
    if (newReceived <= previousReceived) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'amount_received',
        message: 'New received total must be greater than the amount already received; admins handle corrections'
      });
    }
    if (newReceived > previousTotal) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        message: 'amount_received cannot exceed total_amount'
      });
    }

    order.amount_received = Math.round(newReceived * 100) / 100;
    await order.save({ fields: ['amount_received'], transaction: t });

    const delta = Math.round((Number(order.amount_received) - previousReceived) * 100) / 100;
    await this.callHandler(CreateCashTransactionHandler, {
      type: 'order_payment',
      direction: 'in',
      amount: delta,
      ref_type: 'order',
      ref_id: id,
      order_id: id,
      customer_id: order.customerId ?? previousOrder.customer_id,
      note: `Order #${order.order_no} payment`
    });

    emitEvent(EVENTS.ENTITY_UPDATED, {
      ...auditActor(this.context),
      entity: 'order',
      entityId: id,
      before: previousOrder,
      after: order.toJSON()
    }, this.context);

    await order.reload({
      include: [{ model: Customer, as: 'customer' }],
      transaction: t
    });
    return order;
  }
}

export class CorrectOrderFinancialsHandler extends BaseHandler {
  /**
   * Correct an order's rate and total while recording any receipt change in
   * the append-only cash ledger. Intended for partner-authorized corrections.
   */
  async run () {
    const { id, rate, total_amount: totalAmount, amount_received: amountReceived } = this.args;
    const t = this.dbTransaction;

    const order = await Order.findByPk(id, {
      include: [{ model: Customer, as: 'customer' }],
      transaction: t,
      lock: t.LOCK.UPDATE
    });
    if (!order) {
      throw new AppError(Errors.NOT_FOUND, { traceId: this.traceId, message: 'Order not found' });
    }

    const validRate = Number(rate);
    if (!Number.isFinite(validRate) || validRate < 0 || validRate > RATE_MAX) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'rate',
        message: `Rate must be a number between 0 and ${RATE_MAX}`
      });
    }

    const validTotal = Number(totalAmount);
    if (!Number.isFinite(validTotal) || validTotal <= 0 || validTotal > TOTAL_AMOUNT_MAX) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'total_amount',
        message: `total_amount must be greater than 0 and at most ${TOTAL_AMOUNT_MAX}`
      });
    }

    const validReceived = Number(amountReceived);
    if (!Number.isFinite(validReceived) || validReceived < 0 || validReceived > validTotal) {
      throw new AppError(Errors.INVALID_INPUT, {
        traceId: this.traceId,
        field: 'amount_received',
        message: 'amount_received must be between 0 and total_amount'
      });
    }

    const previousOrder = order.toJSON();
    order.rate = validRate;
    order.total_amount = validTotal;
    order.amount_received = validReceived;
    await order.save({
      fields: ['rate', 'total_amount', 'amount_received'],
      transaction: t
    });

    const previousReceived = Number(previousOrder.amount_received);
    const delta = Math.round((validReceived - previousReceived) * 100) / 100;
    if (delta !== 0) {
      await this.callHandler(CreateCashTransactionHandler, {
        type: delta > 0 ? 'order_payment' : 'order_payment_reversal',
        direction: delta > 0 ? 'in' : 'out',
        amount: Math.abs(delta),
        ref_type: 'order',
        ref_id: id,
        note: `Order #${order.order_no} correction: received ${validReceived} (was ${previousReceived})`
      });
    }

    emitEvent(EVENTS.ENTITY_UPDATED, {
      ...auditActor(this.context),
      entity: 'order',
      entityId: id,
      before: previousOrder,
      after: order.toJSON()
    }, this.context);

    await order.reload({
      include: [{ model: Customer, as: 'customer' }],
      transaction: t
    });
    return order;
  }
}

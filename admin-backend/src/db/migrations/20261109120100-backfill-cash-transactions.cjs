'use strict';

// One-time backfill: reconstruct the cash ledger for all pre-ledger data
// (app live since ~September 2026) so the running balance up to "now" is
// correct — the last row's balance_after is the true opening balance for
// the live ledger that starts after this migration.
//
// Sources, in order of trust:
//   1. audit_logs (entity='order', action create|update) — the actual
//      amount_received timeline per order: the create row is the advance,
//      each update row's delta (after − before) is a payment (in) or a
//      correction-down (out, type order_payment_reversal). The audit row's
//      created_at converted to the business day is the money-movement day.
//   2. orders with NO audit trail — one entry for the current
//      amount_received at the order's created_at (best available guess).
//   3. expenses — one 'out' row per expense on its expense_date.
//   4. old_payments — one 'in' row per old payment on its payment_date.
//
// Entries are ordered by the instant they were actually recorded, and the
// running balance (starting at 0) is assigned in that order. Idempotency:
// if cash_transactions already has rows, this migration does nothing.
const { randomUUID } = require('crypto');

module.exports = {
  up: async (queryInterface) => {
    const sequelize = queryInterface.sequelize;

    const [existing] = await sequelize.query(
      'SELECT COUNT(*)::int AS count FROM cash_transactions'
    );
    if (existing[0].count > 0) {
      // eslint-disable-next-line no-console
      console.log('backfill-cash-transactions: table already populated, skipping');
      return;
    }

    // --- 1. order amount_received timeline from audit logs ---
    const [orderLogs] = await sequelize.query(`
      SELECT entity_id, action, before, after, created_at, actor_id
      FROM audit_logs
      WHERE entity = 'order' AND action IN ('create', 'update')
        AND entity_id IS NOT NULL
      ORDER BY created_at ASC
    `);

    // Per order: the first seen received amount, then deltas per update
    const orderTimelines = new Map(); // orderId -> { initialAmount, initialAt, initialActor, deltas: [{delta, at, actor}] }
    for (const log of orderLogs) {
      const afterAmount = Number(log.after?.amount_received ?? 0);
      const beforeAmount = Number(log.before?.amount_received ?? 0);
      let timeline = orderTimelines.get(log.entity_id);
      if (!timeline) {
        timeline = {
          // First log for this order: if it is an update with a non-zero
          // "before", that money also arrived pre-log — count it at the
          // same instant as the starting amount.
          initialAmount: log.action === 'update' ? beforeAmount : 0,
          initialAt: log.created_at,
          initialActor: log.actor_id ?? null,
          deltas: []
        };
        orderTimelines.set(log.entity_id, timeline);
      }
      const delta = afterAmount - beforeAmount;
      if (Math.abs(delta) > 0.0001) {
        timeline.deltas.push({ delta, at: log.created_at, actor: log.actor_id ?? null });
      }
    }

    const events = []; // { at, type, direction, amount, refType, refId, actor }

    for (const [orderId, timeline] of orderTimelines) {
      if (timeline.initialAmount > 0) {
        events.push({
          at: timeline.initialAt,
          type: 'order_payment',
          direction: 'in',
          amount: timeline.initialAmount,
          refType: 'order',
          refId: orderId,
          actor: timeline.initialActor
        });
      }
      for (const { delta, at, actor } of timeline.deltas) {
        events.push({
          at,
          type: delta > 0 ? 'order_payment' : 'order_payment_reversal',
          direction: delta > 0 ? 'in' : 'out',
          amount: Math.abs(delta),
          refType: 'order',
          refId: orderId,
          actor: actor ?? null
        });
      }
    }

    // --- 2. orders with no audit trail (fallback: current amount, once) ---
    const [orphanOrders] = await sequelize.query(`
      SELECT o.id, o.amount_received, o.created_at
      FROM orders o
      WHERE o.amount_received > 0
        AND NOT EXISTS (
          SELECT 1 FROM audit_logs a
          WHERE a.entity = 'order' AND a.entity_id = o.id::text
            AND a.action IN ('create', 'update')
        )
    `);
    for (const order of orphanOrders) {
      events.push({
        at: order.created_at,
        type: 'order_payment',
        direction: 'in',
        amount: Number(order.amount_received),
        refType: 'order',
        refId: order.id,
        actor: null
      });
    }

    // --- 3. expenses (money out, on the expense day) ---
    const [expenses] = await sequelize.query(
      'SELECT id, expense_date, amount, created_at, created_by FROM expenses'
    );
    for (const expense of expenses) {
      events.push({
        at: expense.created_at,
        type: 'expense',
        direction: 'out',
        amount: Number(expense.amount),
        refType: 'expense',
        refId: expense.id,
        actor: expense.created_by ?? null
      });
    }

    // --- 4. old payments (money in, on the payment day) ---
    const [oldPayments] = await sequelize.query(
      'SELECT id, payment_date, amount, created_at, created_by FROM old_payments'
    );
    for (const payment of oldPayments) {
      events.push({
        at: payment.created_at,
        type: 'old_payment',
        direction: 'in',
        amount: Number(payment.amount),
        refType: 'old_payment',
        refId: payment.id,
        actor: payment.created_by ?? null
      });
    }

    // --- order by actual recorded instant, assign running balance from 0 ---
    events.sort((a, b) => new Date(a.at) - new Date(b.at));

    let balance = 0;
    const rows = events.map((event) => {
      const amount = Math.round(event.amount * 100) / 100;
      const balanceBefore = Math.round(balance * 100) / 100;
      balance = Math.round((balanceBefore + (event.direction === 'in' ? amount : -amount)) * 100) / 100;
      return {
        id: randomUUID(),
        transaction_date: event.refType === 'order' || event.refType === 'expense' || event.refType === 'old_payment'
          ? null // filled below per source business day
          : null,
        type: event.type,
        direction: event.direction,
        amount,
        balance_before: balanceBefore,
        balance_after: balance,
        ref_type: event.refType,
        ref_id: event.refId,
        note: 'Backfilled from historical data',
        created_by: event.actor,
        created_at: event.at,
        updated_at: event.at
      };
    });

    // Business day per event: use the source row's *_date column (the day
    // the money moved per the bahi-khata), falling back to the recorded
    // instant converted to IST.
    const dateByRef = new Map();
    for (const expense of expenses) dateByRef.set(`expense:${expense.id}`, expense.expense_date);
    for (const payment of oldPayments) dateByRef.set(`old_payment:${payment.id}`, payment.payment_date);
    for (const order of orphanOrders) dateByRef.set(`order:${order.id}`, null); // orders have no payment-day column — use recorded instant

    const toIstDate = (instant) =>
      new Date(instant).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    events.forEach((event, index) => {
      const fallback = toIstDate(event.at);
      rows[index].transaction_date = dateByRef.get(`${event.refType}:${event.refId}`) ?? fallback;
    });

    if (rows.length === 0) {
      // eslint-disable-next-line no-console
      console.log('backfill-cash-transactions: no historical money movement found, nothing to insert');
      return;
    }

    // Insert in chunks (bulkInsert with a single mega-statement can exceed
    // parameter limits on large datasets)
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await queryInterface.bulkInsert('cash_transactions', rows.slice(i, i + CHUNK));
    }

    // eslint-disable-next-line no-console
    console.log(
      `backfill-cash-transactions: inserted ${rows.length} entries; opening balance going forward = ${balance}`
    );
  },

  down: async (queryInterface) => {
    // Remove only the backfilled rows; live-ledger rows are never touched
    await queryInterface.bulkDelete('cash_transactions', {
      note: 'Backfilled from historical data'
    });
  }
};

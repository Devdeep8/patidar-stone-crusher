'use strict';

// Real foreign keys from the cash ledger to the order and the customer it
// belongs to, so a ledger entry can be traced to "which order, which
// customer" directly (ref_type/ref_id remain — one logical ref for every
// source kind; order_id/customer_id are the structured, joinable columns).
//
// order_id/customer_id are NULL for non-order entries (expenses, old
// payments, manual adjustments). Existing rows are backfilled from
// ref_id where ref_type = 'order'.
//
// Ledger rows are append-only and orders are never deleted, so RESTRICT
// matches the orders → customers convention (a delete that would orphan a
// ledger row is refused rather than silently erasing bahi-khata history).
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('cash_transactions', 'order_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: {
        model: 'orders',
        key: 'id'
      },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT'
    });

    await queryInterface.addColumn('cash_transactions', 'customer_id', {
      type: Sequelize.UUID,
      allowNull: true,
      references: {
        model: 'customers',
        key: 'id'
      },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT'
    });

    // Backfill: order entries get their order + the order's customer. Rows
    // whose ref_id no longer matches an existing order (none expected —
    // orders have no delete path) stay NULL so the FK constraints hold.
    await queryInterface.sequelize.query(`
      UPDATE cash_transactions ct
      SET order_id = o.id,
          customer_id = o.customer_id
      FROM orders o
      WHERE ct.ref_type = 'order'
        AND ct.ref_id = o.id
    `);

    // Day-book joins per order; a customer's whole payment history is a
    // common lookup ("Ramesh ne kab-kab paisa diya").
    await queryInterface.addIndex('cash_transactions', ['order_id']);
    await queryInterface.addIndex('cash_transactions', ['customer_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.removeIndex('cash_transactions', ['customer_id']);
    await queryInterface.removeIndex('cash_transactions', ['order_id']);
    await queryInterface.removeColumn('cash_transactions', 'customer_id');
    await queryInterface.removeColumn('cash_transactions', 'order_id');
  }
};

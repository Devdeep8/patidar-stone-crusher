'use strict';

// Append-only cash ledger. One row = one movement of physical money
// (order payment received, expense paid, old payment collected, manual
// adjustment). Rows are NEVER updated or deleted — corrections are posted
// as reversal rows — so balance_before/balance_after form a trustworthy
// running chain.
//
// transaction_date is the business-local day (Asia/Kolkata) the money moved,
// NOT the order date: an unpaid November order paid in December lands in
// December's ledger on the day the payment was entered.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('cash_transactions', {
      id: {
        type: Sequelize.UUID,
        defaultValue: Sequelize.UUIDV4,
        primaryKey: true,
        allowNull: false
      },
      transaction_date: {
        // Business-local calendar day the money moved (YYYY-MM-DD)
        type: Sequelize.DATEONLY,
        allowNull: false
      },
      type: {
        // order_payment | order_payment_reversal | expense |
        // expense_reversal | old_payment | manual_adjustment
        type: Sequelize.STRING(30),
        allowNull: false
      },
      direction: {
        // in = money into the cash box, out = money out of it
        type: Sequelize.ENUM('in', 'out'),
        allowNull: false
      },
      amount: {
        // Always positive; direction carries the sign
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false
      },
      balance_before: {
        // Running balance immediately before this row
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false
      },
      balance_after: {
        // Running balance immediately after this row
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false
      },
      ref_type: {
        // 'order' | 'expense' | 'old_payment' | null (manual_adjustment)
        type: Sequelize.STRING(30),
        allowNull: true
      },
      ref_id: {
        // Logical ref — no FK, same convention as audit_logs.actor_id
        type: Sequelize.UUID,
        allowNull: true
      },
      note: {
        type: Sequelize.STRING(500),
        allowNull: true
      },
      created_by: {
        // Logical ref to users.id — who posted the entry
        type: Sequelize.UUID,
        allowNull: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false
      }
    });

    // Day-book and monthly statements filter by business day
    await queryInterface.addIndex('cash_transactions', ['transaction_date']);
    // Look up a source row's ledger entries (e.g. an order's payment history)
    await queryInterface.addIndex('cash_transactions', ['ref_type', 'ref_id']);
  },

  down: async (queryInterface) => {
    await queryInterface.dropTable('cash_transactions');
  }
};

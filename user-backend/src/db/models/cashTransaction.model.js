// src/db/models/cashTransaction.model.js
// Append-only cash ledger. One row = one movement of physical money
// (order payment received, expense paid, old payment collected, manual
// adjustment). Rows are NEVER updated or deleted — corrections are posted
// as reversal rows — so balance_before/balance_after form a trustworthy
// running chain. "Balance in hand" = balance_after of the latest row.
export const CASH_TRANSACTION_TYPES = [
  'order_payment', // money received against an order
  'order_payment_reversal', // amount_received reduced on an order (correction)
  'expense', // money paid out (diesel, wages, …)
  'expense_reversal', // expense entry deleted — money returned to the box
  'old_payment', // money received for a pre-app order (no order row)
  'old_payment_reversal', // old-payment entry deleted — money removed from the box
  'manual_adjustment' // opening balance / counted-cash correction
];

export default (sequelize, DataTypes) => {
  const CashTransaction = sequelize.define('CashTransaction', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    transaction_date: {
      // Business-local calendar day the money moved (YYYY-MM-DD, Asia/Kolkata)
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    type: {
      type: DataTypes.STRING(30),
      allowNull: false
    },
    direction: {
      // in = money into the cash box, out = money out of it
      type: DataTypes.ENUM('in', 'out'),
      allowNull: false
    },
    amount: {
      // Always positive; direction carries the sign
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: {
        min: 0.01
      }
    },
    balance_before: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    balance_after: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    ref_type: {
      // 'order' | 'expense' | 'old_payment' | null
      type: DataTypes.STRING(30),
      allowNull: true
    },
    ref_id: {
      // Logical ref — no FK (loose coupling, same as expenses.created_by)
      type: DataTypes.UUID,
      allowNull: true
    },
    order_id: {
      // Real FK to orders — set on order_payment/order_payment_reversal
      // entries so a ledger row traces to its order directly. NULL for
      // expenses, old payments and manual adjustments.
      type: DataTypes.UUID,
      allowNull: true,
      references: {
        model: 'orders',
        key: 'id'
      },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT'
    },
    customer_id: {
      // Real FK to customers — the order's customer, denormalized onto the
      // ledger row so day-book joins and per-customer lookups stay simple
      type: DataTypes.UUID,
      allowNull: true,
      references: {
        model: 'customers',
        key: 'id'
      },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT'
    },
    note: {
      type: DataTypes.STRING(500),
      allowNull: true
    },
    created_by: {
      // Logical ref to users.id — who posted this entry
      type: DataTypes.UUID,
      allowNull: true
    }
  }, {
    tableName: 'cash_transactions',
    underscored: true,
    timestamps: true
  });

  // Day-book joins: entry → its order (#no) → the customer name. The FK
  // columns are owned by the migration; the association mirrors them.
  CashTransaction.associate = (models) => {
    CashTransaction.belongsTo(models.Order, { foreignKey: 'orderId', as: 'order', onDelete: 'RESTRICT' });
    CashTransaction.belongsTo(models.Customer, { foreignKey: 'customerId', as: 'customer', onDelete: 'RESTRICT' });
  };

  // Serialize to the API contract: snake_case keys, plain numbers
  CashTransaction.prototype.toJSON = function () {
    const values = { ...this.get() };
    return {
      id: values.id,
      transaction_date: values.transaction_date,
      type: values.type,
      direction: values.direction,
      amount: Number(values.amount),
      balance_before: Number(values.balance_before),
      balance_after: Number(values.balance_after),
      ref_type: values.ref_type ?? null,
      ref_id: values.ref_id ?? null,
      order_id: values.order_id ?? values.orderId ?? null,
      customer_id: values.customer_id ?? values.customerId ?? null,
      // Flattened from the joined order/customer — null when this entry has
      // no order (expenses, old payments, manual adjustments)
      order_no: values.order ? values.order.order_no : null,
      customer_name: values.customer ? values.customer.name : null,
      note: values.note ?? null,
      created_by: values.created_by ?? null,
      created_at: values.createdAt,
      updated_at: values.updatedAt
    };
  };

  return CashTransaction;
};

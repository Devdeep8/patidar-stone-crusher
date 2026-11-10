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
  'old_payment', // money received for a pre-app order (no order row)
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
      note: values.note ?? null,
      created_by: values.created_by ?? null,
      created_at: values.createdAt,
      updated_at: values.updatedAt
    };
  };

  return CashTransaction;
};

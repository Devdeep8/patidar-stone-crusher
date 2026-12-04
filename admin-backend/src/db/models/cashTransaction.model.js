// Cash ledger rows are append-only. Admin corrections add balancing entries
// rather than rewriting the historical cash movements.
export default (sequelize, DataTypes) => {
  const CashTransaction = sequelize.define('CashTransaction', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    transaction_date: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    type: {
      type: DataTypes.STRING(30),
      allowNull: false
    },
    direction: {
      type: DataTypes.ENUM('in', 'out'),
      allowNull: false
    },
    amount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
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
      type: DataTypes.STRING(30),
      allowNull: true
    },
    ref_id: {
      type: DataTypes.UUID,
      allowNull: true
    },
    orderId: {
      type: DataTypes.UUID,
      field: 'order_id',
      allowNull: true,
      references: { model: 'orders', key: 'id' }
    },
    customerId: {
      type: DataTypes.UUID,
      field: 'customer_id',
      allowNull: true,
      references: { model: 'customers', key: 'id' }
    },
    note: {
      type: DataTypes.STRING(500),
      allowNull: true
    },
    created_by: {
      type: DataTypes.UUID,
      allowNull: true
    }
  }, {
    tableName: 'cash_transactions',
    underscored: true,
    timestamps: true
  });

  CashTransaction.associate = (models) => {
    CashTransaction.belongsTo(models.Order, { foreignKey: 'orderId', as: 'order' });
    CashTransaction.belongsTo(models.Customer, { foreignKey: 'customerId', as: 'customer' });
  };

  return CashTransaction;
};

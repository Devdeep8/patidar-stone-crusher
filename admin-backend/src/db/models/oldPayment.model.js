export default (sequelize, DataTypes) => {
  const OldPayment = sequelize.define('OldPayment', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    payment_date: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    payer_name: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    amount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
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
    tableName: 'old_payments',
    underscored: true,
    timestamps: true
  });

  OldPayment.prototype.toJSON = function () {
    const values = { ...this.get() };
    return {
      id: values.id,
      payment_date: values.payment_date,
      payer_name: values.payer_name,
      amount: Number(values.amount),
      note: values.note ?? null,
      created_by: values.created_by ?? null,
      created_at: values.createdAt,
      updated_at: values.updatedAt
    };
  };

  return OldPayment;
};

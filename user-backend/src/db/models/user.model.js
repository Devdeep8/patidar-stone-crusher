// src/db/models/user.model.js
export default (sequelize, DataTypes) => {
  const User = sequelize.define('User', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
      allowNull: false
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false
    },
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
      validate: {
        isEmail: true
      }
    },
    password: {
      type: DataTypes.STRING,
      allowNull: false
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    role: {
      // partner = owner (full access) | staff = day-to-day entry only.
      // Enforced by hasRole middleware on the routes.
      type: DataTypes.ENUM('partner', 'staff'),
      allowNull: false,
      defaultValue: 'partner'
    },
    tokenVersion: {
      // Bumped to invalidate all outstanding JWTs instantly (e.g. on a role
      // change from the admin panel — the user is logged out immediately).
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    lastLoginAt: {
      type: DataTypes.DATE,
      allowNull: true
    }
  }, {
    tableName: 'users',
    underscored: true,
    timestamps: true
  });

  User.associate = (models) => {
    User.hasMany(models.Session, { foreignKey: 'userId', as: 'sessions' });
  };

  // Never expose the password hash in API responses or logs
  User.prototype.toJSON = function () {
    const values = { ...this.get() };
    delete values.password;
    return values;
  };

  return User;
};

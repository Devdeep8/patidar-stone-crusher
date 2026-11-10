'use strict';

// Roles on user accounts. 'partner' = owner (full access: reports, day-book
// ledger, everything staff can do). 'staff' = day-to-day entry only
// (orders, payments, expenses, old payments, balance view). Existing users
// default to 'partner'; staff accounts are created manually for now.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('users', 'role', {
      type: Sequelize.ENUM('partner', 'staff'),
      allowNull: false,
      defaultValue: 'partner'
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('users', 'role');
    await queryInterface.sequelize.query(
      "DROP TYPE IF EXISTS \"enum_users_role\""
    );
  }
};

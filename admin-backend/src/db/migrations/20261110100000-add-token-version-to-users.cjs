'use strict';

// Token versioning for instant logout: the user's access/refresh JWTs embed
// the token_version at sign time. Bumping the column (e.g. when an admin
// changes the user's role) invalidates every outstanding token immediately —
// the user is logged out of the app and must log in again with the new role.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('users', 'token_version', {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0
    });
  },

  down: async (queryInterface) => {
    await queryInterface.removeColumn('users', 'token_version');
  }
};

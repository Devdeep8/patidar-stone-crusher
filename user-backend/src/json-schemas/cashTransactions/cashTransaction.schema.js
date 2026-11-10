// src/json-schemas/cashTransactions/cashTransaction.schema.js
// Structural input hygiene only — date rules live in the handler.

const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$'; // YYYY-MM-DD (shape only; validity checked in handler)

export const listCashTransactionsSchema = {
  querySchema: {
    type: 'object',
    properties: {
      date: { type: 'string', pattern: DATE_PATTERN }
    }
  }
};

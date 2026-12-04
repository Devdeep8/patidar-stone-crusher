const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

export const listExpensesSchema = {
  querySchema: {
    type: 'object',
    properties: {
      date: { type: 'string', pattern: DATE_PATTERN }
    }
  }
};

export const deleteExpenseSchema = {
  paramsSchema: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    }
  }
};

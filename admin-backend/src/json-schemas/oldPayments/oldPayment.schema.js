const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';

export const listOldPaymentsSchema = {
  querySchema: {
    type: 'object',
    properties: {
      date: { type: 'string', pattern: DATE_PATTERN }
    }
  }
};

export const deleteOldPaymentSchema = {
  paramsSchema: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    }
  }
};

export const updateOldPaymentAmountSchema = {
  paramsSchema: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    }
  },
  bodySchema: {
    type: 'object',
    required: ['amount'],
    additionalProperties: false,
    properties: {
      amount: { type: 'number', exclusiveMinimum: 0, maximum: 9999999 }
    }
  }
};

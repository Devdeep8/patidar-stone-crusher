export const listOrdersSchema = {
  querySchema: {
    type: 'object',
    properties: {
      page: { type: 'integer', minimum: 1, default: 1 },
      limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      q: { type: 'string', maxLength: 200 }
    }
  }
};

export const getOrderByIdSchema = {
  paramsSchema: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    }
  }
};

export const correctOrderAmountsSchema = {
  paramsSchema: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', format: 'uuid' }
    }
  },
  bodySchema: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: {
      total_amount: { type: 'number', exclusiveMinimum: 0 },
      amount_received: { type: 'number', minimum: 0 }
    }
  }
};

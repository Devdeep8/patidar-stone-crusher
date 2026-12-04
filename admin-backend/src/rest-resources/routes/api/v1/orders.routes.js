import { Router } from 'express';
import OrdersController from '@controllers/orders.controller.js';
import asyncHandler from '@src/utils/async-handler.js';
import contextMiddleware from '@src/rest-resources/middlewares/context.middleware.js';
import isAdminAuthenticated from '@src/rest-resources/middlewares/isAdminAuthenticated.middleware.js';
import requestValidationMiddleware from '@src/rest-resources/middlewares/requestValidation.middleware.js';
import {
  correctOrderAmountsSchema,
  listOrdersSchema
} from '@src/json-schemas/orders/order.schema.js';

const router = Router();

router.get(
  '/',
  contextMiddleware(),
  isAdminAuthenticated(),
  requestValidationMiddleware(listOrdersSchema),
  asyncHandler(OrdersController.listOrders)
);

router.patch(
  '/:id',
  contextMiddleware(true),
  isAdminAuthenticated(),
  requestValidationMiddleware(correctOrderAmountsSchema),
  asyncHandler(OrdersController.correctAmounts)
);

export default router;

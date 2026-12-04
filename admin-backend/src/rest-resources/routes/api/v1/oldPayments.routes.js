import { Router } from 'express';
import OldPaymentsController from '@controllers/oldPayments.controller.js';
import asyncHandler from '@src/utils/async-handler.js';
import contextMiddleware from '@src/rest-resources/middlewares/context.middleware.js';
import isAdminAuthenticated from '@src/rest-resources/middlewares/isAdminAuthenticated.middleware.js';
import requestValidationMiddleware from '@src/rest-resources/middlewares/requestValidation.middleware.js';
import {
  deleteOldPaymentSchema,
  listOldPaymentsSchema
} from '@src/json-schemas/oldPayments/oldPayment.schema.js';

const router = Router();

router.get(
  '/',
  contextMiddleware(),
  isAdminAuthenticated(),
  requestValidationMiddleware(listOldPaymentsSchema),
  asyncHandler(OldPaymentsController.listOldPayments)
);

router.delete(
  '/:id',
  contextMiddleware(true),
  isAdminAuthenticated(),
  requestValidationMiddleware(deleteOldPaymentSchema),
  asyncHandler(OldPaymentsController.deleteOldPayment)
);

export default router;

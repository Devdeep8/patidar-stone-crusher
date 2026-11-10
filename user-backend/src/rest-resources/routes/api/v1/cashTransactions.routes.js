import { Router } from 'express';
import CashTransactionsController from '@controllers/cashTransactions.controller.js';
import asyncHandler from '@src/utils/async-handler.js';
import contextMiddleware from '@src/rest-resources/middlewares/context.middleware.js';
import isUserAuthenticated from '@src/rest-resources/middlewares/isUserAuthenticated.middleware.js';
import hasRole from '@src/rest-resources/middlewares/hasRole.middleware.js';
import requestValidationMiddleware from '@src/rest-resources/middlewares/requestValidation.middleware.js';
import {
  listCashTransactionsSchema
} from '@src/json-schemas/cashTransactions/cashTransaction.schema.js';

const router = Router();

/**
 * @route   GET /api/v1/cash-transactions?date=YYYY-MM-DD
 * @desc    Day-book — one day's money movement with running balance (defaults to today)
 * @access  Private — partner only (staff sees entries, not the book)
 */
router.get(
  '/',
  contextMiddleware(false),
  isUserAuthenticated(),
  hasRole('partner'),
  requestValidationMiddleware(listCashTransactionsSchema),
  asyncHandler(CashTransactionsController.listCashTransactions)
);

/**
 * @route   GET /api/v1/cash-transactions/balance
 * @desc    Money in hand right now + today's in/out totals
 * @access  Private — partner and staff (both may see the balance)
 */
router.get(
  '/balance',
  contextMiddleware(false),
  isUserAuthenticated(),
  asyncHandler(CashTransactionsController.getCashBalance)
);

export default router;

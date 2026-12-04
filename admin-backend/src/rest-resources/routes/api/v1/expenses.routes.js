import { Router } from 'express';
import ExpensesController from '@controllers/expenses.controller.js';
import asyncHandler from '@src/utils/async-handler.js';
import contextMiddleware from '@src/rest-resources/middlewares/context.middleware.js';
import isAdminAuthenticated from '@src/rest-resources/middlewares/isAdminAuthenticated.middleware.js';
import requestValidationMiddleware from '@src/rest-resources/middlewares/requestValidation.middleware.js';
import {
  deleteExpenseSchema,
  listExpensesSchema
} from '@src/json-schemas/expenses/expense.schema.js';

const router = Router();

router.get(
  '/',
  contextMiddleware(),
  isAdminAuthenticated(),
  requestValidationMiddleware(listExpensesSchema),
  asyncHandler(ExpensesController.listExpenses)
);

router.delete(
  '/:id',
  contextMiddleware(true),
  isAdminAuthenticated(),
  requestValidationMiddleware(deleteExpenseSchema),
  asyncHandler(ExpensesController.deleteExpense)
);

export default router;

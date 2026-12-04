import { sendResponse } from '@src/helpers/response.helpers.js';
import {
  DeleteExpenseHandler,
  ListExpensesHandler
} from '@src/services/expenses/expense.handler.js';

class ExpensesController {
  static async listExpenses(req, res, next) {
    const result = await ListExpensesHandler.execute({ ...req.query }, req.context);
    sendResponse({ req, res, next }, result, 'Expenses retrieved successfully');
  }

  static async deleteExpense(req, res, next) {
    const result = await DeleteExpenseHandler.execute({ ...req.params }, req.context);
    sendResponse({ req, res, next }, result, 'Expense deleted and ledger corrected successfully');
  }
}

export default ExpensesController;

// CashTransactionsController: cash-ledger endpoints, delegates business logic to handlers
import { sendResponse } from '@src/helpers/response.helpers.js';
import {
  ListCashTransactionsHandler,
  GetCashBalanceHandler
} from '@src/services/cashTransactions/cashTransaction.handler.js';
import { todayInBusinessTimeZone } from '@src/helpers/time.helpers.js';

class CashTransactionsController {
  /** GET /api/v1/cash-transactions?date=YYYY-MM-DD — day-book with running balance */
  static async listCashTransactions(req, res, next) {
    const result = await ListCashTransactionsHandler.execute(
      { date: req.query.date ?? todayInBusinessTimeZone() },
      req.context
    );
    sendResponse({ req, res, next }, result, 'Cash transactions retrieved successfully');
  }

  /** GET /api/v1/cash-transactions/balance — money in hand + today's in/out */
  static async getCashBalance(req, res, next) {
    const result = await GetCashBalanceHandler.execute({}, req.context);
    sendResponse({ req, res, next }, result, 'Cash balance retrieved successfully');
  }
}

export default CashTransactionsController;

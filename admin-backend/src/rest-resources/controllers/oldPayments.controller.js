import { sendResponse } from '@src/helpers/response.helpers.js';
import {
  DeleteOldPaymentHandler,
  ListOldPaymentsHandler
} from '@src/services/oldPayments/oldPayment.handler.js';

class OldPaymentsController {
  static async listOldPayments(req, res, next) {
    const result = await ListOldPaymentsHandler.execute({ ...req.query }, req.context);
    sendResponse({ req, res, next }, result, 'Old payments retrieved successfully');
  }

  static async deleteOldPayment(req, res, next) {
    const result = await DeleteOldPaymentHandler.execute({ ...req.params }, req.context);
    sendResponse({ req, res, next }, result, 'Old payment deleted and ledger corrected successfully');
  }
}

export default OldPaymentsController;

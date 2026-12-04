import { sendResponse } from '@src/helpers/response.helpers.js';
import {
  CorrectOrderAmountsHandler,
  ListOrdersHandler
} from '@src/services/orders/order.handler.js';

class OrdersController {
  static async listOrders(req, res, next) {
    const result = await ListOrdersHandler.execute({ ...req.query }, req.context);
    sendResponse({ req, res, next }, result, 'Orders retrieved successfully');
  }

  static async correctAmounts(req, res, next) {
    const result = await CorrectOrderAmountsHandler.execute(
      { ...req.params, ...req.body },
      req.context
    );
    sendResponse({ req, res, next }, result, 'Order amounts corrected successfully');
  }
}

export default OrdersController;

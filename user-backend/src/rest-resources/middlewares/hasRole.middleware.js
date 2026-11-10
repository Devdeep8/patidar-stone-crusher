// src/rest-resources/middlewares/hasRole.middleware.js
// Role gate for user routes. Must run AFTER isUserAuthenticated() — it reads
// the user attached to req.context.
//
// Roles:
//   partner — owner: full access (reports, day-book ledger, all writes)
//   staff   — day-to-day entry: orders, payments, expenses, old payments,
//             balance in hand — but NOT reports or the transaction day-book
import { AppError } from '@src/errors/app.error.js';
import Errors from '@src/errors/errorCodes.js';

/**
 * Allow the request only for the given role(s).
 * @param {...string} roles one or more of 'partner' | 'staff'
 */
export default function hasRole (...roles) {
  return (req, _res, next) => {
    const role = req.context?.user?.role;
    if (!role || !roles.includes(role)) {
      return next(
        new AppError(Errors.FORBIDDEN, {
          traceId: req.traceId,
          message: 'You do not have permission to access this'
        })
      );
    }
    next();
  };
}

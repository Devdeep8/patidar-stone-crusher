// src/rest-resources/routes/api/v1/index.js
import { Router } from "express";
import authRoutes from "./auth.routes.js";
import ordersRoutes from "./orders.routes.js";
import customersRoutes from "./customers.routes.js";
import expensesRoutes from "./expenses.routes.js";
import oldPaymentsRoutes from "./oldPayments.routes.js";
import cashTransactionsRoutes from "./cashTransactions.routes.js";
import reportsRoutes from "./reports.routes.js";
import demoRoutes from "./demo.routes.js";
import blogsRoutes from "./blogs.routes.js";
const router = Router();

// Register all v1 routes here.
router.use("/auth", authRoutes);
router.use("/orders", ordersRoutes);
router.use("/customers", customersRoutes);
router.use("/expenses", expensesRoutes);
router.use("/old-payments", oldPaymentsRoutes);
router.use("/cash-transactions", cashTransactionsRoutes);
router.use("/reports", reportsRoutes);
router.use("/demo", demoRoutes);
router.use("/blogs", blogsRoutes);

export default router;

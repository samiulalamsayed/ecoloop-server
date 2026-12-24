import { Router } from "express";

import jwtMiddleware from "../middlewares/jwt.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";

import {
    getAllPayments,
    getAdminPaymentDetails,
} from "../controllers/admin-payment.controller.js";

const router = Router();

// Admin-only payment management
router.use(jwtMiddleware);
router.use(roleMiddleware("admin"));

// GET /api/admin/payments
router.get("/", getAllPayments);

// GET /api/admin/payments/:id
router.get("/:id", getAdminPaymentDetails);

export default router;
import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import { createOperator } from "../controllers/operator.controller.js";

const router = Router();

// Create operator (Admin only)
router.post(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    createOperator
);

export default router;
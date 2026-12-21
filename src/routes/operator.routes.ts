import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import { createOperator, getAllOperators, } from "../controllers/operator.controller.js";

const router = Router();

// Get Operator list
router.get(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    getAllOperators
);

// Create operator (Admin only)
router.post(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    createOperator
);

export default router;
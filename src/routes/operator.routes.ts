import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import { createOperator, getAllOperators, getSingleOperator, } from "../controllers/operator.controller.js";

const router = Router();

// Get Operator list
router.get(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    getAllOperators
);

// Get Single operator
router.get(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    getSingleOperator
);

// Create operator (Admin only)
router.post(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    createOperator
);

export default router;
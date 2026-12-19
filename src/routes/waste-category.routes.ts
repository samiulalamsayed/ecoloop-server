import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";

import {
    createWasteCategory,
    getAllWasteCategories,
    getSingleWasteCategory,
    updateWasteCategory,
    deleteWasteCategory,
} from "../controllers/waste-category.controller.js";

const router = Router();

// Get all waste categories (Public)
router.get("/", getAllWasteCategories);

// Get single waste category (Public)
router.get("/:id", getSingleWasteCategory);

// Create waste category (Admin only)
router.post(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    createWasteCategory
);

// Update waste category (Admin only)
router.patch(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    updateWasteCategory
);

// Delete waste category (Admin only)
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    deleteWasteCategory
);

export default router;
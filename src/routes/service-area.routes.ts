import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";

import {
    createServiceArea,
    getAllServiceAreas,
    getSingleServiceArea,
    updateServiceArea,
    deleteServiceArea,
} from "../controllers/service-area.controller.js";

const router = Router();

// Get all service areas (Public)
router.get("/", getAllServiceAreas);

// Get single service area (Public)
router.get("/:id", getSingleServiceArea);

// Create service area (Admin only)
router.post(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    createServiceArea
);

// Update service area (Admin only)
router.patch(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    updateServiceArea
);

// Delete service area (Admin only)
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    deleteServiceArea
);

export default router;
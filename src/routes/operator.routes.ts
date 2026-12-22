import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import jwtMiddleware from "../middlewares/jwt.middleware.js";
import upload from "../middlewares/upload.middleware.js";
import {
    createOperator,
    getAllOperators,
    getSingleOperator,
    updateOperator,
    toggleOperatorStatus,
    deleteOperator,
} from "../controllers/operator.controller.js";

import {
    getMyAssignedRequests,
    scheduleWastePickup,
    recordWasteCollection,
    uploadCollectionProof,
} from "../controllers/waste-request.controller.js";

const router = Router();

// Get Operator's Assigned Requests
router.get(
    "/my-requests",
    jwtMiddleware,
    roleMiddleware("operator"),
    getMyAssignedRequests
);

// Schedule Waste Pickup
router.patch(
    "/my-requests/:id/schedule",
    jwtMiddleware,
    roleMiddleware("operator"),
    scheduleWastePickup
);

// Upload Collection Proof Image
router.post(
    "/my-requests/:id/collection-proof",
    jwtMiddleware,
    roleMiddleware("operator"),
    upload.single("image"),
    uploadCollectionProof
);

// Record Waste Collection
router.patch(
    "/my-requests/:id/collect",
    jwtMiddleware,
    roleMiddleware("operator"),
    recordWasteCollection
);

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

// Update Operator Information
router.patch(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    updateOperator
);

// Update Operator
router.patch(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    updateOperator
);

// Activate / Deactivate Operator
router.patch(
    "/:id/status",
    authMiddleware,
    roleMiddleware("admin"),
    toggleOperatorStatus
);

// Create operator (Admin only)
router.post(
    "/",
    authMiddleware,
    roleMiddleware("admin"),
    createOperator
);

// Delete Operator
router.delete(
    "/:id",
    authMiddleware,
    roleMiddleware("admin"),
    deleteOperator
);

export default router;
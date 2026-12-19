import { Router } from "express";
import jwtMiddleware from "../middlewares/jwt.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";

import {
    createWasteRequest,
    getMyWasteRequests,
    getSingleMyWasteRequest,
    cancelMyWasteRequest,
} from "../controllers/waste-request.controller.js";

const router = Router();

// Create Waste Request (Customer only)
router.post(
    "/",
    jwtMiddleware,
    roleMiddleware("customer"),
    createWasteRequest
);

// Get My Waste Requests (Customer only)
router.get(
    "/",
    jwtMiddleware,
    roleMiddleware("customer"),
    getMyWasteRequests
);

// Get Single My Waste Request (Customer only)
router.get(
    "/:id",
    jwtMiddleware,
    roleMiddleware("customer"),
    getSingleMyWasteRequest
);

// Cancel My Waste Request (Customer only)
router.patch(
    "/:id/cancel",
    jwtMiddleware,
    roleMiddleware("customer"),
    cancelMyWasteRequest
);

export default router;
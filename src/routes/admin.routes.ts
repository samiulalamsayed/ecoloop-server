import { Router } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import {
    getAllWasteRequests,
    getSingleWasteRequest,
    approveWasteRequest,
    rejectWasteRequest,
    reassignWasteRequestOperator,
    cancelAdminWasteRequest,
    deleteWasteRequest,
} from "../controllers/waste-request.controller.js";
import { getAdminDashboardStats, getAdminDashboardAnalytics, } from "../controllers/admin-dashboard.controller.js";

const router = Router();

// Get admin dashboard statistics
router.get(
    "/dashboard-stats",
    authMiddleware,
    roleMiddleware("admin"),
    getAdminDashboardStats
);

// Get admin dashboard analytics
router.get(
    "/dashboard-analytics",
    authMiddleware,
    roleMiddleware("admin"),
    getAdminDashboardAnalytics
);

// Get all waste requests
router.get(
    "/waste-requests",
    authMiddleware,
    roleMiddleware("admin"),
    getAllWasteRequests
);

// Get single waste request
router.get(
    "/waste-requests/:id",
    authMiddleware,
    roleMiddleware("admin"),
    getSingleWasteRequest
);

// Approve waste request and assign operator
router.patch(
    "/waste-requests/:id/approve",
    authMiddleware,
    roleMiddleware("admin"),
    approveWasteRequest
);

// Reject waste request
router.patch(
    "/waste-requests/:id/reject",
    authMiddleware,
    roleMiddleware("admin"),
    rejectWasteRequest
);

// Reasign Operator
router.patch(
    "/waste-requests/:id/reassign",
    authMiddleware,
    roleMiddleware("admin"),
    reassignWasteRequestOperator
);

// Cancel Waste Request (Admin, before collection)
router.patch(
    "/waste-requests/:id/cancel",
    authMiddleware,
    roleMiddleware("admin"),
    cancelAdminWasteRequest
);

// Delete Wate Request
router.delete(
    "/waste-requests/:id",
    authMiddleware,
    roleMiddleware("admin"),
    deleteWasteRequest
);

// Change a user's role
router.patch(
    "/users/:userId/role",
    authMiddleware,
    roleMiddleware("admin"),
    async (req, res, next) => {
        try {
            const { role } = req.body;
            const userId = req.params.userId;

            if (typeof userId !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Invalid user ID!",
                });
            }

            // Prevent admin from changing their own role
            const currentUser = res.locals.user;

            if (currentUser.id === userId) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot change your own role!",
                });
            }

            if (!["admin", "operator", "customer"].includes(role)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid user role!",
                });
            }

            const result = await auth.api.setRole({
                body: {
                    userId,
                    role,
                },
                headers: fromNodeHeaders(req.headers),
            });

            res.status(200).json({
                success: true,
                message: "User role updated successfully!",
                data: result,
            });
        } catch (error) {
            next(error);
        }
    }
);

export default router;

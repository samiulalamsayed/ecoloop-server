import { Router } from "express";

import jwtMiddleware from "../middlewares/jwt.middleware.js";

import {
    getMyNotifications,
    markNotificationAsRead,
    markAllNotificationsAsRead,
} from "../controllers/notification.controller.js";

const router = Router();

// All routes require authentication
router.use(jwtMiddleware);

// Get notifications
router.get("/", getMyNotifications);

// Mark all as read
router.patch("/read-all", markAllNotificationsAsRead);

// Mark one as read
router.patch("/:id/read", markNotificationAsRead);

export default router;
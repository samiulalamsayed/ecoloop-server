import { Request, Response } from "express";
import mongoose from "mongoose";
import Notification from "../models/notification.model.js";

// Get logged-in user's notifications
export const getMyNotifications = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = res.locals.user.id;

        const notifications = await Notification.find({
            userId,
        })
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();

        const unreadCount = await Notification.countDocuments({
            userId,
            isRead: false,
        });

        return res.status(200).json({
            success: true,
            message: "Notifications retrieved successfully",
            data: {
                notifications,
                unreadCount,
            },
        });
    } catch (error) {
        console.error("Get notifications error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve notifications",
        });
    }
};

// Mark single notification as read
export const markNotificationAsRead = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = res.locals.user.id;
        const id = req.params.id;

        // Validate notification ID
        if (
            typeof id !== "string" ||
            !mongoose.isValidObjectId(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID",
            });
        }

        // Find notification belonging to logged-in user
        const notification = await Notification.findOne({
            _id: new mongoose.Types.ObjectId(id),
            userId,
        });

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: "Notification not found",
            });
        }

        // Mark as read
        notification.isRead = true;
        await notification.save();

        return res.status(200).json({
            success: true,
            message: "Notification marked as read",
            data: notification,
        });
    } catch (error) {
        console.error("Mark notification as read error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update notification",
        });
    }
};

// Mark all notifications as read
export const markAllNotificationsAsRead = async (
    req: Request,
    res: Response
) => {
    try {
        const userId = res.locals.user.id;

        await Notification.updateMany(
            {
                userId,
                isRead: false,
            },
            {
                $set: { isRead: true },
            }
        );

        return res.status(200).json({
            success: true,
            message: "All notifications marked as read",
        });
    } catch (error) {
        console.error("Mark all notifications as read error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to update notifications",
        });
    }
};
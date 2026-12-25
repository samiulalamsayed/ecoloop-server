import Notification, {
    NotificationType,
} from "../models/notification.model.js";

interface CreateNotificationData {
    userId: string;
    title: string;
    message: string;
    type: NotificationType;
    link?: string;
}

// Single notification
export const createNotification = async (
    data: CreateNotificationData
) => {
    return Notification.create({
        userId: data.userId,
        title: data.title,
        message: data.message,
        type: data.type,
        link: data.link || "",
    });
};

// Multiple notifications
export const createNotifications = async (
    notifications: CreateNotificationData[]
) => {
    if (!notifications.length) return;

    return Notification.insertMany(notifications);
};
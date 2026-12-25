import mongoose, { Schema, Document } from "mongoose";

export type NotificationType =
    | "REQUEST"
    | "APPROVAL"
    | "REJECTION"
    | "SCHEDULE"
    | "COLLECTION"
    | "PAYMENT"
    | "RECYCLING";

export interface INotification extends Document {
    userId: string;
    title: string;
    message: string;
    type: NotificationType;
    link?: string;
    isRead: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
    {
        userId: {
            type: String,
            required: true,
            index: true,
        },

        title: {
            type: String,
            required: true,
            trim: true,
        },

        message: {
            type: String,
            required: true,
            trim: true,
        },

        type: {
            type: String,
            enum: [
                "REQUEST",
                "APPROVAL",
                "REJECTION",
                "SCHEDULE",
                "COLLECTION",
                "PAYMENT",
                "RECYCLING",
            ],
            required: true,
        },

        link: {
            type: String,
            default: "",
        },

        isRead: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
    }
);

notificationSchema.index({ userId: 1, createdAt: -1 });

const Notification = mongoose.model<INotification>(
    "Notification",
    notificationSchema
);

export default Notification;
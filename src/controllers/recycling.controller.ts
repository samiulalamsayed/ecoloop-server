import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import WasteRequest from "../models/waste-request.model.js";
import RecyclingCenter from "../models/recycling-center.model.js";
import { db } from "../config/auth.js";
import Operator from "../models/operator.model.js";
import { createNotifications } from "../utils/notification.js";

// Notify Customer and Admins when recycling is completed
const notifyRecyclingCompleted = async (
    customerId: string,
    requestId: string,
    requestNumber: string
) => {
    try {
        const admins = await db
            .collection("user")
            .find({ role: "admin" })
            .project({ _id: 1 })
            .toArray();

        const notifications = [
            {
                userId: customerId,
                title: "Recycling Completed",
                message: `Recycling for your collection request ${requestNumber} has been completed successfully.`,
                type: "RECYCLING" as const,
                link: `/dashboard/requests/${requestId}`,
            },
            ...admins
                .filter((admin) => admin._id)
                .map((admin) => ({
                    userId: String(admin._id),
                    title: "Recycling Completed",
                    message: `Recycling has been completed for request ${requestNumber}.`,
                    type: "RECYCLING" as const,
                    link: `/admin/requests/${requestId}`,
                })),
        ];

        await createNotifications(notifications);
    } catch (error) {
        console.error("Recycling notification error:", error);
    }
};

// Get Active Recycling Centers
export const getActiveRecyclingCenters = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const centers = await RecyclingCenter.find({
            isActive: true,
        }).select("name address");

        return res.status(200).json({
            success: true,
            data: centers,
        });
    } catch (error) {
        next(error);
    }
};

// Record Recycling Information
export const recordRecycling = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { items } = req.body;
        const operatorId = res.locals.user.id;

        // Validate Request ID
        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        // Validate Items
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Recycling information is required!",
            });
        }

        // Find Assigned Waste Request
        const wasteRequest = await WasteRequest.findOne({
            _id: id,
            assignedOperator: operatorId,
        });

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Assigned waste request not found!",
            });
        }

        const activeOperator = await Operator.findOne({
            userId: operatorId,
            isActive: true,
        });

        if (!activeOperator) {
            return res.status(403).json({
                success: false,
                message: "Operator account is inactive!",
            });
        }

        // Check Payment Status
        if (
            wasteRequest.status !== "PAID" ||
            wasteRequest.paymentStatus !== "PAID"
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "Recycling can only be recorded after successful payment!",
            });
        }

        // Check Items Length
        if (items.length !== wasteRequest.items.length) {
            return res.status(400).json({
                success: false,
                message:
                    "Recycling information must be provided for every category!",
            });
        }

        const submittedCategories = new Set<string>();

        // Validate Submitted Recycling Items
        for (const item of items) {
            if (
                !item ||
                typeof item.category !== "string" ||
                !mongoose.Types.ObjectId.isValid(item.category) ||
                typeof item.recyclableWeight !== "number" ||
                !Number.isFinite(item.recyclableWeight) ||
                item.recyclableWeight < 0 ||
                typeof item.nonRecyclableWeight !== "number" ||
                !Number.isFinite(item.nonRecyclableWeight) ||
                item.nonRecyclableWeight < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid recycling item data.",
                });
            }

            // Check Duplicate Categories
            if (submittedCategories.has(item.category)) {
                return res.status(400).json({
                    success: false,
                    message: "Duplicate waste category found!",
                });
            }

            submittedCategories.add(item.category);

            // Validate Recycling Center
            if (
                item.recyclingCenter !== undefined &&
                item.recyclingCenter !== null &&
                item.recyclingCenter !== ""
            ) {
                if (
                    typeof item.recyclingCenter !== "string" ||
                    !mongoose.Types.ObjectId.isValid(
                        item.recyclingCenter
                    )
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid recycling center ID!",
                    });
                }

                const center = await RecyclingCenter.findOne({
                    _id: item.recyclingCenter,
                    isActive: true,
                });

                if (!center) {
                    return res.status(400).json({
                        success: false,
                        message:
                            "Selected recycling center does not exist or is inactive.",
                    });
                }
            }

            // Validate Processing Notes
            if (
                item.processingNotes !== undefined &&
                typeof item.processingNotes !== "string"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid processing notes!",
                });
            }
        }

        // Process Every Waste Category
        for (const requestItem of wasteRequest.items) {
            const submittedItem = items.find(
                (item) =>
                    item.category === requestItem.category.toString()
            );

            if (!submittedItem) {
                return res.status(400).json({
                    success: false,
                    message:
                        "Recycling information is missing for a selected category!",
                });
            }

            // Check Actual Weight
            if (
                requestItem.actualWeight === undefined ||
                requestItem.actualWeight === null
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Actual collected weight is missing!",
                });
            }

            // Validate Total Processed Weight
            const totalProcessedWeight =
                submittedItem.recyclableWeight +
                submittedItem.nonRecyclableWeight;

            if (
                Math.abs(
                    totalProcessedWeight - requestItem.actualWeight
                ) > 0.000001
            ) {
                return res.status(400).json({
                    success: false,
                    message: `Recyclable and non-recyclable weight must equal actual collected weight for ${requestItem.categoryName}!`,
                });
            }

            // Save Recycling Information
            requestItem.recyclableWeight =
                submittedItem.recyclableWeight;

            requestItem.nonRecyclableWeight =
                submittedItem.nonRecyclableWeight;

            requestItem.recyclingCenter =
                submittedItem.recyclingCenter || undefined;

            requestItem.processingNotes =
                submittedItem.processingNotes?.trim() || undefined;

            requestItem.processingStatus = "PROCESSED";
        }

        // Check All Categories Processed
        const allProcessed = wasteRequest.items.every(
            (item) => item.processingStatus === "PROCESSED"
        );

        // Complete Waste Request
        if (allProcessed) {
            wasteRequest.status = "COMPLETED";
        }

        // Save Waste Request
        await wasteRequest.save();

        // Notify Customer and Admins when all categories are processed
        if (allProcessed) {
            await notifyRecyclingCompleted(
                String(wasteRequest.customer),
                String(wasteRequest._id),
                String(wasteRequest.requestNumber)
            );
        }

        return res.status(200).json({
            success: true,
            message: allProcessed
                ? "Recycling recorded successfully! Request completed."
                : "Recycling recorded successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};
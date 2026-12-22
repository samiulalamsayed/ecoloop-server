import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import WasteRequest from "../models/waste-request.model.js";

export const recordRecycling = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { items } = req.body;
        const operatorId = res.locals.user.id;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Recycling information is required!",
            });
        }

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

        if (
            wasteRequest.status !== "PAID" ||
            wasteRequest.paymentStatus !== "PAID"
        ) {
            return res.status(400).json({
                success: false,
                message: "Recycling can only be recorded after successful payment!",
            });
        }

        if (items.length !== wasteRequest.items.length) {
            return res.status(400).json({
                success: false,
                message: "Recycling information must be provided for every category!",
            });
        }

        const submittedCategories = new Set<string>();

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
                    message: "Invalid recycling category or weight!",
                });
            }

            if (submittedCategories.has(item.category)) {
                return res.status(400).json({
                    success: false,
                    message: "Duplicate waste category found!",
                });
            }

            submittedCategories.add(item.category);

            if (
                item.recyclingCenter !== undefined &&
                item.recyclingCenter !== null &&
                (
                    typeof item.recyclingCenter !== "string" ||
                    !mongoose.Types.ObjectId.isValid(item.recyclingCenter)
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid recycling center ID!",
                });
            }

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

        for (const requestItem of wasteRequest.items) {
            const submittedItem = items.find(
                (item) =>
                    item.category === requestItem.category.toString()
            );

            if (!submittedItem) {
                return res.status(400).json({
                    success: false,
                    message: "Recycling information is missing for a selected category!",
                });
            }

            if (
                requestItem.actualWeight === undefined ||
                requestItem.actualWeight === null
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Actual collected weight is missing!",
                });
            }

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

        const allProcessed = wasteRequest.items.every(
            (item) => item.processingStatus === "PROCESSED"
        );

        if (allProcessed) {
            wasteRequest.status = "COMPLETED";
        }

        await wasteRequest.save();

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

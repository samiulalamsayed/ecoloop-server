import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";

import WasteRequest from "../models/waste-request.model.js";
import WasteCategory from "../models/waste-category.model.js";
import ServiceArea from "../models/service-area.model.js";
import { auth } from "../config/auth.js";
import { fromNodeHeaders } from "better-auth/node";

// Get All Waste Requests
export const getAllWasteRequests = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const requests = await WasteRequest.find()
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            message: "All waste requests retrieved successfully!",
            data: requests,
        });
    } catch (error) {
        next(error);
    }
};

// Generate Unique Request Number
const generateRequestNumber = () => {
    return `ECO-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
};

// Create Waste Request
export const createWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user;

        const {
            items,
            pickupAddress,
            city,
            preferredPickupDate,
            preferredTimeSlot,
            additionalInstructions,
        } = req.body;

        if (
            !Array.isArray(items) ||
            items.length === 0 ||
            !pickupAddress ||
            !city ||
            !preferredPickupDate ||
            !preferredTimeSlot
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide all required request information!",
            });
        }

        // Validate active service area
        const serviceArea = await ServiceArea.findOne({
            name: city,
            isActive: true,
        });

        if (!serviceArea) {
            return res.status(400).json({
                success: false,
                message: "Selected service area is not available!",
            });
        }

        // Validate preferred pickup date
        const pickupDate = new Date(preferredPickupDate);

        if (
            Number.isNaN(pickupDate.getTime()) ||
            pickupDate < new Date(new Date().setHours(0, 0, 0, 0))
        ) {
            return res.status(400).json({
                success: false,
                message: "Please select a valid future pickup date!",
            });
        }

        // Validate and prepare selected waste categories
        const categoryIds = items.map((item: any) => item.category);

        if (
            categoryIds.some(
                (id: string) => !mongoose.Types.ObjectId.isValid(id)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid waste category ID!",
            });
        }

        const uniqueCategoryIds = new Set(categoryIds);

        if (uniqueCategoryIds.size !== categoryIds.length) {
            return res.status(400).json({
                success: false,
                message: "Duplicate waste categories are not allowed!",
            });
        }

        const categoryDocuments = await WasteCategory.find({
            _id: { $in: categoryIds },
            isActive: true,
        });

        if (categoryDocuments.length !== categoryIds.length) {
            return res.status(400).json({
                success: false,
                message: "One or more selected categories are unavailable!",
            });
        }

        let estimatedFee = 0;

        const requestItems = items.map((item: any) => {
            const category = categoryDocuments.find(
                (category) => category._id.toString() === item.category
            );

            const estimatedWeight = Number(item.estimatedWeight);

            if (
                !Number.isFinite(estimatedWeight) ||
                estimatedWeight <= 0
            ) {
                throw new Error("Estimated weight must be greater than zero!");
            }

            const pricePerKg = category!.pricePerKg;

            estimatedFee += estimatedWeight * pricePerKg;

            return {
                category: category!._id,
                categoryName: category!.name,
                estimatedWeight,
                pricePerKg,
                description: item.description,
                image: item.image,
            };
        });

        // Create collection request
        const wasteRequest = await WasteRequest.create({
            requestNumber: generateRequestNumber(),
            customer: user.id,
            items: requestItems,
            pickupAddress,
            city: serviceArea.name,
            preferredPickupDate: pickupDate,
            preferredTimeSlot,
            additionalInstructions,
            estimatedFee,
            status: "REQUESTED",
            paymentStatus: "UNPAID",
        });

        res.status(201).json({
            success: true,
            message: "Waste collection request created successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Get My Waste Requests
export const getMyWasteRequests = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user;

        const requests = await WasteRequest.find({
            customer: user.id,
        }).sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            message: "Your waste requests retrieved successfully!",
            data: requests,
        });
    } catch (error) {
        next(error);
    }
};

// Get Single My Waste Request
export const getSingleMyWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user;
        const id = req.params.id;

        if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        const wasteRequest = await WasteRequest.findOne({
            _id: id,
            customer: user.id,
        });

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Waste request retrieved successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Cancel My Waste Request
export const cancelMyWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user;
        const id = req.params.id;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        const wasteRequest = await WasteRequest.findOne({
            _id: id,
            customer: user.id,
        });

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        const cancellableStatuses = [
            "REQUESTED",
            "APPROVED",
            "SCHEDULED",
        ];

        if (!cancellableStatuses.includes(wasteRequest.status)) {
            return res.status(400).json({
                success: false,
                message: "This request can no longer be cancelled!",
            });
        }

        wasteRequest.status = "CANCELLED";
        wasteRequest.paymentStatus = "CANCELLED";

        await wasteRequest.save();

        res.status(200).json({
            success: true,
            message: "Waste request cancelled successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Approve customer Waste Request
export const approveWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { operatorId } = req.body;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        if (
            typeof operatorId !== "string" ||
            !mongoose.Types.ObjectId.isValid(operatorId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid operator ID is required!",
            });
        }

        const wasteRequest = await WasteRequest.findById(id);

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        if (wasteRequest.status !== "REQUESTED") {
            return res.status(400).json({
                success: false,
                message: "Only requested waste collections can be approved!",
            });
        }

        const operator = await auth.api.listUsers({
            query: {
                filterField: "id",
                filterValue: operatorId,
                limit: 1,
            },
            headers: fromNodeHeaders(req.headers),
        });

        const selectedOperator = operator.users[0];

        if (
            !selectedOperator ||
            selectedOperator.role !== "operator" ||
            selectedOperator.banned
        ) {
            return res.status(400).json({
                success: false,
                message: "Active operator not found!",
            });
        }

        wasteRequest.assignedOperator = operatorId;
        wasteRequest.status = "APPROVED";

        await wasteRequest.save();

        res.status(200).json({
            success: true,
            message: "Waste request approved and operator assigned successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Reject Customer waste request
export const rejectWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { rejectionReason } = req.body;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        if (
            typeof rejectionReason !== "string" ||
            !rejectionReason.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Rejection reason is required!",
            });
        }

        const wasteRequest = await WasteRequest.findById(id);

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        if (wasteRequest.status !== "REQUESTED") {
            return res.status(400).json({
                success: false,
                message: "Only requested waste collections can be rejected!",
            });
        }

        wasteRequest.status = "REJECTED";
        wasteRequest.rejectionReason = rejectionReason.trim();

        await wasteRequest.save();

        res.status(200).json({
            success: true,
            message: "Waste request rejected successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};
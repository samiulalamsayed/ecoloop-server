import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";

import WasteRequest from "../models/waste-request.model.js";
import WasteCategory from "../models/waste-category.model.js";
import ServiceArea from "../models/service-area.model.js";
import { auth, db } from "../config/auth.js";
import { fromNodeHeaders } from "better-auth/node";
import Operator from "../models/operator.model.js";
import cloudinary from "../config/cloudinary.js";
import Payment from "../models/payment.model.js";
import { createNotifications } from "../utils/notification.js";

const notifyAdmins = async (
    title: string,
    message: string,
    type: "REQUEST" | "PAYMENT" | "RECYCLING",
    link: string
) => {
    const admins = await db.collection("user")
        .find({ role: "admin" })
        .project({ _id: 1 })
        .toArray();

    const notifications = admins
        .filter((admin) => admin._id)
        .map((admin) => ({
            userId: String(admin._id),
            title,
            message,
            type,
            link,
        }));

    if (notifications.length) {
        await createNotifications(notifications);
    }
};

// Get All Waste Requests with Global Search, Filters & Pagination
export const getAllWasteRequests = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const {
            search,
            status,
            paymentStatus,
            page = "1",
            limit = "10",
        } = req.query;

        const currentPage = Math.max(1, Number(page) || 1);
        const pageSize = Math.min(100, Math.max(1, Number(limit) || 10));

        const filter: Record<string, any> = {};

        // Global Search
        if (typeof search === "string" && search.trim()) {
            const searchRegex = {
                $regex: search.trim(),
                $options: "i",
            };

            // Search Customer by name, email or phone number
            const customers = await db.collection("user").find({
                $or: [
                    { name: searchRegex },
                    { email: searchRegex },
                    { phoneNumber: searchRegex },
                ],
            }).project({ _id: 1 }).toArray();

            const customerIds = customers.map((customer) =>
                String(customer._id)
            );

            // Search by Request Number OR Customer Information
            filter.$or = [
                {
                    requestNumber: searchRegex,
                },
                {
                    customer: {
                        $in: customerIds,
                    },
                },
            ];
        }

        // Filter by Request Status
        if (typeof status === "string" && status.trim()) {
            filter.status = status.trim().toUpperCase();
        }

        // Filter by Payment Status
        if (typeof paymentStatus === "string" && paymentStatus.trim()) {
            filter.paymentStatus = paymentStatus.trim().toUpperCase();
        }

        const totalRequests = await WasteRequest.countDocuments(filter);

        const wasteRequests = await WasteRequest.find(filter)
            .sort({ createdAt: -1 })
            .skip((currentPage - 1) * pageSize)
            .limit(pageSize);

        // Get Customer Details
        const customerIds = [
            ...new Set(wasteRequests.map((request) => request.customer)),
        ];

        const customerObjectIds = customerIds
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .map((id) => new mongoose.Types.ObjectId(id));

        const customers = await db.collection("user").find({
            _id: { $in: customerObjectIds },
        }).project({
            name: 1,
            email: 1,
            phoneNumber: 1,
        }).toArray();

        const customerMap = new Map(
            customers.map((customer) => [
                customer._id.toString(),
                {
                    name: customer.name,
                    email: customer.email,
                    phoneNumber: customer.phoneNumber || "",
                },
            ])
        );

        const requestsWithCustomerDetails = wasteRequests.map((request) => ({
            ...request.toObject(),
            customerDetails: customerMap.get(request.customer) || null,
        }));

        res.status(200).json({
            success: true,
            message: "Waste requests retrieved successfully!",
            pagination: {
                currentPage,
                totalPages: Math.ceil(totalRequests / pageSize),
                totalRequests,
                pageSize,
            },
            data: requestsWithCustomerDetails,
        });
    } catch (error) {
        next(error);
    }
};

// Get Single Waste Request (Admin)
export const getSingleWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        const wasteRequest = await WasteRequest.findById(id);

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        // Get related Payment information
        const payment = await Payment.findOne({
            wasteRequest: wasteRequest._id,
        })
            .sort({ createdAt: -1 })
            .select("_id")
            .lean();

        // Get Customer information
        const customer = await auth.api.getUser({
            query: {
                id: wasteRequest.customer,
            },
            headers: fromNodeHeaders(req.headers),
        });

        // Get Assigned Operator information
        let assignedOperator = null;

        if (wasteRequest.assignedOperator) {
            const operator = await auth.api.getUser({
                query: {
                    id: wasteRequest.assignedOperator,
                },
                headers: fromNodeHeaders(req.headers),
            });

            if (operator) {
                assignedOperator = {
                    id: operator.id,
                    name: operator.name,
                    email: operator.email,
                };
            }
        }

        res.status(200).json({
            success: true,
            message: "Waste request retrieved successfully!",
            data: {
                ...wasteRequest.toObject(),

                paymentId: payment?._id.toString() ?? null,

                customer: customer
                    ? {
                        id: customer.id,
                        name: customer.name,
                        email: customer.email,
                    }
                    : null,

                assignedOperator,
            },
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
            contactPhone,
            city,
            preferredPickupDate,
            preferredTimeSlot,
            additionalInstructions,
        } = req.body;

        // Validate required information
        if (
            !Array.isArray(items) ||
            items.length === 0 ||
            !pickupAddress ||
            !contactPhone ||
            !city ||
            !preferredPickupDate ||
            !preferredTimeSlot
        ) {
            return res.status(400).json({
                success: false,
                message: "Please provide all required request information!",
            });
        }

        // Validate contact phone number
        const normalizedPhone = String(contactPhone).trim();

        if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid Bangladeshi mobile number!",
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

        // Validate selected waste categories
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

        // Validate estimated weights
        for (const item of items) {
            const estimatedWeight = Number(item.estimatedWeight);

            if (
                !Number.isFinite(estimatedWeight) ||
                estimatedWeight <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Estimated weight must be greater than zero!",
                });
            }
        }

        // Calculate estimated fee and prepare request items
        let estimatedFee = 0;

        const requestItems = items.map((item: any) => {
            const category = categoryDocuments.find(
                (category) => category._id.toString() === item.category
            );

            const estimatedWeight = Number(item.estimatedWeight);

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
            contactPhone: normalizedPhone,
            city: serviceArea.name,
            preferredPickupDate: pickupDate,
            preferredTimeSlot,
            additionalInstructions,
            estimatedFee,
            status: "REQUESTED",
            paymentStatus: "UNPAID",
        });

        try {
            await notifyAdmins(
                "New Collection Request",
                `A new collection request ${wasteRequest.requestNumber} has been submitted.`,
                "REQUEST",
                `/admin/requests/${wasteRequest._id}`
            );
        } catch (error) {
            console.error("New request notification error:", error);
        }

        return res.status(201).json({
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

        // Get Assigned Operator Information
        let assignedOperator = null;

        if (wasteRequest.assignedOperator) {
            const operator = await Operator.findOne({
                userId: wasteRequest.assignedOperator,
            }).select("fullName email phoneNumber");

            if (operator) {
                assignedOperator = {
                    id: operator.userId,
                    name: operator.fullName,
                    email: operator.email,
                    phoneNumber: operator.phoneNumber,
                };
            }
        }

        res.status(200).json({
            success: true,
            message: "Waste request retrieved successfully!",
            data: {
                ...wasteRequest.toObject(),
                assignedOperator,
            },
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
        wasteRequest.paymentStatus = "UNPAID";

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

        const activeOperator = await Operator.findOne({
            userId: operatorId,
            isActive: true,
        });

        if (!activeOperator) {
            return res.status(400).json({
                success: false,
                message: "Operator is inactive or not registered!",
            });
        }

        wasteRequest.assignedOperator = operatorId;
        wasteRequest.status = "APPROVED";

        await wasteRequest.save();

        try {
            await createNotifications([
                {
                    userId: wasteRequest.customer,
                    title: "Request Approved",
                    message: `Your collection request ${wasteRequest.requestNumber} has been approved.`,
                    type: "APPROVAL",
                    link: `/dashboard/requests/${wasteRequest._id}`,
                },
                {
                    userId: selectedOperator.id,
                    title: "New Request Assigned",
                    message: `Collection request ${wasteRequest.requestNumber} has been assigned to you.`,
                    type: "REQUEST",
                    link: `/operator/requests/${wasteRequest._id}`,
                },
            ]);
        } catch (error) {
            console.error("Request approval notification error:", error);
        }

        res.status(200).json({
            success: true,
            message: "Waste request approved and operator assigned successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Reassign Operator to Waste Request
export const reassignWasteRequestOperator = async (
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

        if (
            !["APPROVED", "SCHEDULED"].includes(wasteRequest.status)
        ) {
            return res.status(400).json({
                success: false,
                message: "Operator can only be reassigned before collection starts!",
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

        const activeOperator = await Operator.findOne({
            userId: operatorId,
            isActive: true,
        });

        if (!activeOperator) {
            return res.status(400).json({
                success: false,
                message: "Operator is inactive or not registered!",
            });
        }

        wasteRequest.assignedOperator = operatorId;

        await wasteRequest.save();

        return res.status(200).json({
            success: true,
            message: "Operator reassigned successfully!",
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

        try {
            await createNotifications([
                {
                    userId: wasteRequest.customer,
                    title: "Request Rejected",
                    message: `Your collection request ${wasteRequest.requestNumber} has been rejected. Reason: ${wasteRequest.rejectionReason}`,
                    type: "REJECTION",
                    link: `/dashboard/requests/${wasteRequest._id}`,
                },
            ]);
        } catch (error) {
            console.error("Request rejection notification error:", error);
        }

        res.status(200).json({
            success: true,
            message: "Waste request rejected successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Get Operator's Assigned Waste Requests
export const getMyAssignedRequests = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const operatorId = res.locals.user.id;

        const wasteRequests = await WasteRequest.find({
            assignedOperator: operatorId,
        }).sort({ createdAt: -1 });

        const customerIds = [
            ...new Set(
                wasteRequests.map((request) => request.customer)
            ),
        ];

        const userCollection =
            mongoose.connection.db?.collection("user");

        if (!userCollection) {
            throw new Error("Better Auth user collection not found!");
        }

        // Convert valid IDs to MongoDB ObjectIds
        const objectIds = customerIds
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
            .map((id) => new mongoose.Types.ObjectId(id));

        // Search using both String and ObjectId
        const users = await userCollection
            .find({
                $or: [
                    {
                        _id: {
                            $in: customerIds,
                        },
                    },
                    {
                        _id: {
                            $in: objectIds,
                        },
                    },
                ],
            } as any)
            .project({
                name: 1,
                email: 1,
                phoneNumber: 1,
            })
            .toArray();

        console.log("Matched Customers:", users);

        const userMap = new Map(
            users.map((user) => [
                String(user._id),
                {
                    name: user.name,
                    email: user.email,
                    phoneNumber: user.phoneNumber,
                },
            ])
        );

        const populatedRequests = wasteRequests.map((request) => {
            const requestData = request.toObject();

            return {
                ...requestData,
                customer:
                    userMap.get(String(request.customer)) || null,
            };
        });

        res.status(200).json({
            success: true,
            message: "Assigned waste requests retrieved successfully!",
            totalRequests: populatedRequests.length,
            data: populatedRequests,
        });
    } catch (error) {
        next(error);
    }
};

// Schedule Waste Pickup
export const scheduleWastePickup = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { scheduledPickupDate, scheduledTimeSlot } = req.body;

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

        if (!scheduledPickupDate || !scheduledTimeSlot) {
            return res.status(400).json({
                success: false,
                message: "Pickup date and time slot are required!",
            });
        }

        const pickupDate = new Date(scheduledPickupDate);

        if (Number.isNaN(pickupDate.getTime())) {
            return res.status(400).json({
                success: false,
                message: "Invalid pickup date!",
            });
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (pickupDate < today) {
            return res.status(400).json({
                success: false,
                message: "Pickup date cannot be in the past!",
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

        if (wasteRequest.status !== "APPROVED") {
            return res.status(400).json({
                success: false,
                message: "Only approved requests can be scheduled!",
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

        wasteRequest.scheduledPickupDate = pickupDate;
        wasteRequest.scheduledTimeSlot = scheduledTimeSlot.trim();
        wasteRequest.status = "SCHEDULED";

        await wasteRequest.save();

        try {
            await createNotifications([
                {
                    userId: wasteRequest.customer,
                    title: "Pickup Scheduled",
                    message: `Your collection request ${wasteRequest.requestNumber} has been scheduled.`,
                    type: "SCHEDULE",
                    link: `/dashboard/requests/${wasteRequest._id}`,
                },
            ]);
        } catch (error) {
            console.error("Pickup schedule notification error:", error);
        }

        res.status(200).json({
            success: true,
            message: "Waste pickup scheduled successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Record Waste Collection
export const recordWasteCollection = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const {
            items,
            collectionProof,
            collectionNotes,
            collectionDate,
        } = req.body;

        const actualCollectionDate = new Date(collectionDate);

        if (
            !collectionDate ||
            Number.isNaN(actualCollectionDate.getTime())
        ) {
            return res.status(400).json({
                success: false,
                message: "A valid collection date is required!",
            });
        }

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
                message: "Actual weight for each category is required!",
            });
        }

        if (
            collectionProof !== undefined &&
            typeof collectionProof !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid collection proof!",
            });
        }

        if (
            collectionNotes !== undefined &&
            typeof collectionNotes !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid collection notes!",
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

        if (wasteRequest.status !== "SCHEDULED") {
            return res.status(400).json({
                success: false,
                message: "Only scheduled requests can be collected!",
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

        // Validate actual weight for every selected category
        if (items.length !== wasteRequest.items.length) {
            return res.status(400).json({
                success: false,
                message: "Actual weight must be provided for every selected category!",
            });
        }

        const submittedCategories = new Set<string>();

        for (const item of items) {
            if (
                !item ||
                typeof item.category !== "string" ||
                !mongoose.Types.ObjectId.isValid(item.category) ||
                typeof item.actualWeight !== "number" ||
                !Number.isFinite(item.actualWeight) ||
                item.actualWeight <= 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid category or actual weight!",
                });
            }

            if (submittedCategories.has(item.category)) {
                return res.status(400).json({
                    success: false,
                    message: "Duplicate waste category found!",
                });
            }

            submittedCategories.add(item.category);
        }

        for (const requestItem of wasteRequest.items) {
            const submittedItem = items.find(
                (item) =>
                    item.category === requestItem.category.toString()
            );

            if (!submittedItem) {
                return res.status(400).json({
                    success: false,
                    message: "Actual weight is missing for a selected category!",
                });
            }

            requestItem.actualWeight = submittedItem.actualWeight;
        }

        wasteRequest.collectionProof = collectionProof?.trim() || undefined;
        wasteRequest.collectionNotes = collectionNotes?.trim() || undefined;
        wasteRequest.collectionDate = actualCollectionDate;

        const finalFee = wasteRequest.items.reduce(
            (total, item) => {
                return total + (item.actualWeight! * item.pricePerKg);
            },
            0
        );

        wasteRequest.finalFee = Number(finalFee.toFixed(2));

        // Step 4: collection recorded -> COLLECTED
        wasteRequest.status = "COLLECTED";

        // Step 5: final fee calculated above -> AWAITING_PAYMENT
        wasteRequest.status = "AWAITING_PAYMENT";

        await wasteRequest.save();

        try {
            await createNotifications([
                {
                    userId: wasteRequest.customer,
                    title: "Waste Collected",
                    message: `Waste collection for request ${wasteRequest.requestNumber} has been completed. Your final collection fee is ৳${wasteRequest.finalFee}.`,
                    type: "COLLECTION",
                    link: `/dashboard/requests/${wasteRequest._id}`,
                },
            ]);
        } catch (error) {
            console.error("Waste collection notification error:", error);
        }

        res.status(200).json({
            success: true,
            message: "Waste collection recorded successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Upload Collection Proof Image
export const uploadCollectionProof = async (
    req: Request,
    res: Response
) => {
    try {
        const { id } = req.params;
        const operatorId = res.locals.user.id;

        // Check uploaded image
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Collection proof image is required!",
            });
        }

        // Find assigned waste request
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

        // Allow upload only for scheduled requests
        if (wasteRequest.status !== "SCHEDULED") {
            return res.status(400).json({
                success: false,
                message: "Collection proof can only be uploaded for scheduled requests!",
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

        // Convert image buffer to Base64
        const imageBase64 = `data:${req.file.mimetype};base64,${req.file.buffer.toString("base64")}`;

        // Upload image to Cloudinary
        const uploadedImage = await cloudinary.uploader.upload(
            imageBase64,
            {
                folder: "ecoloop/collection-proofs",
                resource_type: "image",
            }
        );

        // Save image URL
        wasteRequest.collectionProof = uploadedImage.secure_url;
        await wasteRequest.save();

        return res.status(200).json({
            success: true,
            message: "Collection proof uploaded successfully!",
            data: {
                collectionProof: uploadedImage.secure_url,
            },
        });
    } catch (error) {
        console.error("Collection Proof Upload Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to upload collection proof image!",
        });
    }
};

// Cancel Waste Request (Admin, before collection)
export const cancelAdminWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        const wasteRequest = await WasteRequest.findById(id);

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        if (
            !["REQUESTED", "APPROVED", "SCHEDULED"].includes(
                wasteRequest.status
            )
        ) {
            return res.status(400).json({
                success: false,
                message:
                    "This request can no longer be cancelled!",
            });
        }

        wasteRequest.status = "CANCELLED";
        wasteRequest.paymentStatus = "UNPAID";

        await wasteRequest.save();

        try {
            await createNotifications([
                {
                    userId: wasteRequest.customer,
                    title: "Request Cancelled",
                    message: `Your collection request ${wasteRequest.requestNumber} has been cancelled by administration.`,
                    type: "REQUEST",
                    link: `/dashboard/requests/${wasteRequest._id}`,
                },
            ]);
        } catch (error) {
            console.error(
                "Admin cancel notification error:",
                error
            );
        }

        return res.status(200).json({
            success: true,
            message: "Waste request cancelled successfully!",
            data: wasteRequest,
        });
    } catch (error) {
        next(error);
    }
};

// Delete Waste Request (Admin)
export const deleteWasteRequest = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        const wasteRequest = await WasteRequest.findById(id);

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        const hasCollectionRecord =
            !!wasteRequest.collectionDate ||
            !!wasteRequest.collectionProof ||
            !!wasteRequest.items.some(
                (item) => item.actualWeight !== undefined
            );

        const hasPaymentRecord =
            wasteRequest.paymentStatus === "PAID";

        if (hasCollectionRecord || hasPaymentRecord) {
            return res.status(400).json({
                success: false,
                message:
                    "Cannot delete a request with collection or payment records!",
            });
        }

        await WasteRequest.findByIdAndDelete(id);

        return res.status(200).json({
            success: true,
            message: "Waste request deleted successfully!",
        });
    } catch (error) {
        next(error);
    }
};
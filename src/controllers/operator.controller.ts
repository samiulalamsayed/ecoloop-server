import type { Request, Response, NextFunction } from "express";
import { auth, db } from "../config/auth.js";
import { fromNodeHeaders } from "better-auth/node";
import Operator from "../models/operator.model.js";
import mongoose from "mongoose";
import WasteRequest from "../models/waste-request.model.js";
import { Readable } from "stream";
import cloudinary from "../config/cloudinary.js";

export const createOperator = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { fullName, email, phoneNumber, temporaryPassword } = req.body;

        if (!fullName || !email || !phoneNumber || !temporaryPassword) {
            return res.status(400).json({
                success: false,
                message: "All fields are required!",
            });
        }

        if (!/^01[3-9]\d{8}$/.test(phoneNumber.trim())) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid Bangladeshi phone number.",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingOperator = await Operator.findOne({
            email: normalizedEmail,
        });

        if (existingOperator) {
            return res.status(409).json({
                success: false,
                message: "Operator already exists!",
            });
        }

        const result = await auth.api.createUser({
            body: {
                name: fullName.trim(),
                email: normalizedEmail,
                password: temporaryPassword,
                role: "operator",
            },
            headers: fromNodeHeaders(req.headers),
        });

        const operator = await Operator.create({
            userId: result.user.id,
            fullName: result.user.name,
            email: result.user.email,
            phoneNumber: phoneNumber.trim(),
        });

        res.status(201).json({
            success: true,
            message: "Operator account created successfully!",
            data: operator,
        });
    } catch (error) {
        next(error);
    }
};

// Get All Operators with Search, Filter, Sorting & Pagination
export const getAllOperators = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const {
            search = "",
            status = "all",
            sortBy = "createdAt",
            sortOrder = "desc",
            page = "1",
            limit = "10",
        } = req.query;

        const currentPage = Math.max(1, Number(page) || 1);
        const perPage = Math.max(1, Number(limit) || 10);
        const skip = (currentPage - 1) * perPage;

        const query: Record<string, unknown> = {};

        // Search by name, email and phone number
        if (typeof search === "string" && search.trim()) {
            query.$or = [
                { fullName: { $regex: search.trim(), $options: "i" } },
                { email: { $regex: search.trim(), $options: "i" } },
                { phoneNumber: { $regex: search.trim(), $options: "i" } },
            ];
        }

        // Filter by operator status
        if (status === "active") {
            query.isActive = true;
        } else if (status === "inactive") {
            query.isActive = false;
        }

        // Sorting
        const allowedSortFields = ["createdAt", "fullName", "email"];
        const selectedSortField =
            typeof sortBy === "string" &&
                allowedSortFields.includes(sortBy)
                ? sortBy
                : "createdAt";

        const sortDirection = sortOrder === "asc" ? 1 : -1;

        const [operators, totalOperators] = await Promise.all([
            Operator.find(query)
                .sort({ [selectedSortField]: sortDirection })
                .skip(skip)
                .limit(perPage),

            Operator.countDocuments(query),
        ]);

        res.status(200).json({
            success: true,
            message: "Operators retrieved successfully!",
            data: operators,
            pagination: {
                currentPage,
                perPage,
                totalOperators,
                totalPages: Math.ceil(totalOperators / perPage),
                hasNextPage: currentPage * perPage < totalOperators,
                hasPrevPage: currentPage > 1,
            },
        });
    } catch (error) {
        next(error);
    }
};

// Get Single Operator with Assigned Requests & Statistics
export const getSingleOperator = async (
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
                message: "Invalid operator ID!",
            });
        }

        const operator = await Operator.findById(id);

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator not found!",
            });
        }

        // Get all assigned collection requests
        const assignedRequests = await WasteRequest.find({
            assignedOperator: operator.userId,
        }).sort({ createdAt: -1 });

        // Get Customer information from Better Auth user collection
        const customerIds = [
            ...new Set(assignedRequests.map((request) => request.customer)),
        ];

        const customers = await db.collection("user").aggregate([
            {
                $match: {
                    $or: [
                        { id: { $in: customerIds } },
                        {
                            $expr: {
                                $in: [{ $toString: "$_id" }, customerIds],
                            },
                        },
                    ],
                },
            },
            {
                $project: {
                    name: 1,
                    email: 1,
                },
            },
        ]).toArray();

        const customerMap = new Map(
            customers.map((customer) => [
                customer._id.toString(),
                {
                    name: customer.name,
                    email: customer.email,
                },
            ])
        );

        const requestsWithCustomerDetails = assignedRequests.map((request) => ({
            ...request.toObject(),
            customerDetails: customerMap.get(request.customer) || {
                name: "Unknown Customer",
                email: "",
            },
        }));

        // Calculate operator statistics
        const statistics = await WasteRequest.aggregate([
            {
                $match: {
                    assignedOperator: operator.userId,
                },
            },
            {
                $group: {
                    _id: null,

                    totalAssignedRequests: { $sum: 1 },

                    completedRequests: {
                        $sum: {
                            $cond: [
                                { $eq: ["$status", "COMPLETED"] },
                                1,
                                0,
                            ],
                        },
                    },

                    totalWasteCollected: {
                        $sum: {
                            $sum: "$items.actualWeight",
                        },
                    },

                    totalRecycledWaste: {
                        $sum: {
                            $sum: "$items.recyclableWeight",
                        },
                    },

                    totalRevenue: {
                        $sum: {
                            $cond: [
                                { $eq: ["$paymentStatus", "PAID"] },
                                { $ifNull: ["$finalFee", 0] },
                                0,
                            ],
                        },
                    },
                },
            },
        ]);

        const operatorStatistics = statistics[0] || {
            totalAssignedRequests: 0,
            completedRequests: 0,
            totalWasteCollected: 0,
            totalRecycledWaste: 0,
            totalRevenue: 0,
        };

        res.status(200).json({
            success: true,
            message: "Operator details retrieved successfully!",
            data: {
                operator,
                assignedRequests: requestsWithCustomerDetails,
                statistics: operatorStatistics,
            },
        });
    } catch (error) {
        next(error);
    }
};

// Update Operator Information
export const updateOperator = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { fullName, email, phoneNumber } = req.body;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid operator ID!",
            });
        }

        if (
            typeof fullName !== "string" ||
            !fullName.trim() ||
            typeof email !== "string" ||
            !email.trim() ||
            typeof phoneNumber !== "string" ||
            !phoneNumber.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Full name, email and phone number are required!",
            });
        }

        if (!/^01[3-9]\d{8}$/.test(phoneNumber.trim())) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid Bangladeshi phone number.",
            });
        }

        const operator = await Operator.findById(id);

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator not found!",
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existingOperator = await Operator.findOne({
            email: normalizedEmail,
            _id: { $ne: id },
        });

        if (existingOperator) {
            return res.status(409).json({
                success: false,
                message: "Email is already in use!",
            });
        }

        await auth.api.adminUpdateUser({
            body: {
                userId: operator.userId,
                data: {
                    name: fullName.trim(),
                    email: normalizedEmail,
                },
            },
            headers: fromNodeHeaders(req.headers),
        });

        operator.fullName = fullName.trim();
        operator.email = normalizedEmail;
        operator.phoneNumber = phoneNumber.trim();

        await operator.save();

        res.status(200).json({
            success: true,
            message: "Operator updated successfully!",
            data: operator,
        });
    } catch (error) {
        next(error);
    }
};

// Activate / Deactivate Operator
export const toggleOperatorStatus = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;
        const { isActive } = req.body;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid operator ID!",
            });
        }

        if (typeof isActive !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isActive must be a boolean value!",
            });
        }

        const operator = await Operator.findById(id);

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator not found!",
            });
        }

        // Deactivation must also block sign-in (ban the auth
        // user); activation unbans. Existing JWTs remain valid
        // until expiry, but work endpoints check isActive.
        if (isActive) {
            await auth.api.unbanUser({
                body: { userId: operator.userId },
                headers: fromNodeHeaders(req.headers),
            });
        } else {
            await auth.api.banUser({
                body: {
                    userId: operator.userId,
                    banReason: "Deactivated by admin",
                },
                headers: fromNodeHeaders(req.headers),
            });
        }

        operator.isActive = isActive;
        await operator.save();

        res.status(200).json({
            success: true,
            message: `Operator ${isActive ? "activated" : "deactivated"} successfully!`,
            data: operator,
        });
    } catch (error) {
        next(error);
    }
};

// Delete Operator
export const deleteOperator = async (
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
                message: "Invalid operator ID!",
            });
        }

        const operator = await Operator.findById(id);

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator not found!",
            });
        }

        // Check collection records
        const collectionExists = await WasteRequest.exists({
            assignedOperator: operator.userId,
            status: {
                $in: [
                    "COLLECTED",
                    "AWAITING_PAYMENT",
                    "PAID",
                    "COMPLETED",
                ],
            },
        });

        if (collectionExists) {
            operator.isActive = false;
            await operator.save();

            return res.status(200).json({
                success: true,
                message:
                    "Operator has collection records. Operator deactivated instead of deleting.",
                data: operator,
            });
        }

        // Prevent deletion if requests are still assigned
        const assignedRequests = await WasteRequest.exists({
            assignedOperator: operator.userId,
            status: {
                $nin: ["CANCELLED", "REJECTED"],
            },
        });

        if (assignedRequests) {
            return res.status(400).json({
                success: false,
                message:
                    "Please reassign or cancel assigned requests before deleting this operator!",
            });
        }

        // Remove Better Auth user
        await auth.api.removeUser({
            body: {
                userId: operator.userId,
            },
            headers: fromNodeHeaders(req.headers),
        });

        // Remove Operator record
        await Operator.findByIdAndDelete(id);

        res.status(200).json({
            success: true,
            message: "Operator deleted successfully!",
        });
    } catch (error) {
        next(error);
    }
};


// Get Own Operator Profile
export const getMyOperatorProfile = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const userId = res.locals.user.id;

        const operator = await Operator.findOne({ userId });

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator profile not found!",
            });
        }

        // Find BetterAuth user by id or MongoDB _id
        const userFilter = {
            $or: [
                { id: userId },
                {
                    $expr: {
                        $eq: [{ $toString: "$_id" }, userId],
                    },
                },
            ],
        };

        const user = await db.collection("user").findOne(
            userFilter,
            {
                projection: {
                    image: 1,
                    name: 1,
                },
            }
        );

        res.status(200).json({
            success: true,
            message: "Operator profile retrieved successfully!",
            data: {
                operator,
                image: user?.image || "",
            },
        });
    } catch (error) {
        next(error);
    }
};


// Update Own Operator Profile
export const updateMyOperatorProfile = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const userId = res.locals.user.id;
        const { fullName, phoneNumber } = req.body;

        if (
            typeof fullName !== "string" ||
            !fullName.trim() ||
            typeof phoneNumber !== "string" ||
            !phoneNumber.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Name and phone number are required!",
            });
        }

        const normalizedName = fullName.trim();
        const normalizedPhone = phoneNumber.trim();

        if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
            return res.status(400).json({
                success: false,
                message: "Please enter a valid Bangladeshi phone number.",
            });
        }

        const operator = await Operator.findOne({ userId });

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator profile not found!",
            });
        }

        const userFilter = {
            $or: [
                { id: userId },
                {
                    $expr: {
                        $eq: [{ $toString: "$_id" }, userId],
                    },
                },
            ],
        };

        const userUpdate = await db.collection("user").updateOne(
            userFilter,
            {
                $set: {
                    name: normalizedName,
                },
            }
        );

        if (userUpdate.matchedCount === 0) {
            return res.status(404).json({
                success: false,
                message: "BetterAuth user not found!",
            });
        }

        operator.fullName = normalizedName;
        operator.phoneNumber = normalizedPhone;

        await operator.save();

        res.status(200).json({
            success: true,
            message: "Profile updated successfully!",
            data: operator,
        });
    } catch (error) {
        next(error);
    }
};


// Upload Operator Profile Picture
export const uploadOperatorProfileImage = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const userId = res.locals.user.id;

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select an image!",
            });
        }

        const operator = await Operator.findOne({ userId });

        if (!operator) {
            return res.status(404).json({
                success: false,
                message: "Operator profile not found!",
            });
        }

        const userFilter = {
            $or: [
                { id: userId },
                {
                    $expr: {
                        $eq: [{ $toString: "$_id" }, userId],
                    },
                },
            ],
        };

        // Upload image to Cloudinary
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "ecoloop/operators",
                resource_type: "image",
            },
            async (error, result) => {
                try {
                    if (error || !result) {
                        return res.status(500).json({
                            success: false,
                            message: "Profile image upload failed!",
                        });
                    }

                    // Save Cloudinary URL to BetterAuth user
                    const updateResult = await db.collection("user").updateOne(
                        userFilter,
                        {
                            $set: {
                                image: result.secure_url,
                            },
                        }
                    );

                    if (updateResult.matchedCount === 0) {
                        return res.status(404).json({
                            success: false,
                            message: "BetterAuth user not found!",
                        });
                    }

                    res.status(200).json({
                        success: true,
                        message: "Profile picture updated successfully!",
                        data: {
                            imageUrl: result.secure_url,
                        },
                    });
                } catch (error) {
                    next(error);
                }
            }
        );

        Readable.from(req.file.buffer).pipe(stream);
    } catch (error) {
        next(error);
    }
};

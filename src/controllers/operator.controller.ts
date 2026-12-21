import type { Request, Response, NextFunction } from "express";
import { auth } from "../config/auth.js";
import { fromNodeHeaders } from "better-auth/node";
import Operator from "../models/operator.model.js";
import mongoose from "mongoose";
import WasteRequest from "../models/waste-request.model.js";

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

export const getAllOperators = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const operators = await Operator.find().sort({
            createdAt: -1,
        });

        res.status(200).json({
            success: true,
            message: "Operators retrieved successfully!",
            totalOperators: operators.length,
            data: operators,
        });
    } catch (error) {
        next(error);
    }
};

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

        res.status(200).json({
            success: true,
            message: "Operator retrieved successfully!",
            data: operator,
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
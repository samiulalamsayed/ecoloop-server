import type { Request, Response, NextFunction } from "express";
import { auth } from "../config/auth.js";
import { fromNodeHeaders } from "better-auth/node";
import Operator from "../models/operator.model.js";
import mongoose from "mongoose";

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
import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";

import Payment from "../models/payment.model.js";

const PAYMENT_STATUSES = ["PENDING", "PAID", "FAILED"] as const;

// Get all payments
export const getAllPayments = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const page = Math.max(
            1,
            Number(req.query.page) || 1
        );

        const limit = Math.min(
            50,
            Math.max(1, Number(req.query.limit) || 10)
        );

        const skip = (page - 1) * limit;

        const filter: Record<string, any> = {};

        // Filter by payment status
        const status = req.query.status;

        if (
            typeof status === "string" &&
            PAYMENT_STATUSES.includes(
                status as (typeof PAYMENT_STATUSES)[number]
            )
        ) {
            filter.status = status;
        }

        // Search by transaction ID
        const search = req.query.search;

        if (typeof search === "string" && search.trim()) {
            filter.transactionId = {
                $regex: search.trim().replace(
                    /[.*+?^${}()|[\]\\]/g,
                    "\\$&"
                ),
                $options: "i",
            };
        }

        const [payments, total] = await Promise.all([
            Payment.find(filter)
                .select(
                    [
                        "transactionId",
                        "wasteRequest",
                        "customer",
                        "amount",
                        "currency",
                        "status",
                        "gateway",
                        "validationId",
                        "bankTransactionId",
                        "receiptNumber",
                        "paidAt",
                        "failedAt",
                        "failureReason",
                        "createdAt",
                    ].join(" ")
                )
                .populate("wasteRequest", "requestNumber")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),

            Payment.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            message: "Payments fetched successfully!",
            data: payments,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        });

    } catch (error) {
        next(error);
    }
};


// Get payment details
export const getAdminPaymentDetails = async (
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
                message: "Invalid payment ID!",
            });
        }

        const payment = await Payment.findById(id)
            .select(
                [
                    "transactionId",
                    "wasteRequest",
                    "customer",
                    "amount",
                    "currency",
                    "status",
                    "gateway",
                    "validationId",
                    "bankTransactionId",
                    "receiptNumber",
                    "paidAt",
                    "failedAt",
                    "failureReason",
                    "createdAt",
                    "updatedAt",
                ].join(" ")
            )
            .populate("wasteRequest")
            .lean();

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found!",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Payment details fetched successfully!",
            data: payment,
        });

    } catch (error) {
        next(error);
    }
};
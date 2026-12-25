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
            .populate("wasteRequest", "requestNumber")
            .lean();

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found!",
            });
        }

        // Get customer information from Better Auth user collection
        const collection = mongoose.connection.db!.collection("user");
        const customerId = String(payment.customer);

        const projection = {
            projection: {
                name: 1,
                email: 1,
                phoneNumber: 1,
            },
        };

        let customer = null;

        if (mongoose.Types.ObjectId.isValid(customerId)) {
            customer = await collection.findOne(
                { _id: new mongoose.Types.ObjectId(customerId) },
                projection
            );
        }

        if (!customer) {
            customer = await collection.findOne(
                { _id: customerId } as never,
                projection
            );
        }

        return res.status(200).json({
            success: true,
            message: "Payment details fetched successfully!",
            data: {
                ...payment,
                customer: customer
                    ? {
                        id: String(customer._id),
                        name: customer.name || "Unknown Customer",
                        email: customer.email || "Not available",
                        phoneNumber:
                            customer.phoneNumber || "Not available",
                    }
                    : null,
            },
        });
    } catch (error) {
        next(error);
    }
};
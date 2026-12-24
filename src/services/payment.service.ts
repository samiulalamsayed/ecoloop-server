import mongoose from "mongoose";

import Payment from "../models/payment.model.js";
import WasteRequest from "../models/waste-request.model.js";

import {
    validatePayment,
    queryTransaction,
} from "./sslcommerz.service.js";

type GatewayValidation = {
    status: string;
    tran_id: string;
    val_id: string;
    amount: string | number;
    currency: string;
    bank_tran_id?: string;
};

type GatewayTransaction = {
    tran_id: string;
    status: string;
    val_id?: string;
};

type GatewayTransactionResponse = {
    APIConnect: string;
    element?: GatewayTransaction[];
};

type PendingPayment = {
    transactionId: string;
};

export type ReconciliationResult = {
    status: "PAID" | "FAILED" | "PENDING";
    transactionId: string;
};

type ProcessedPayment = {
    status: "PAID";
    transactionId: string;
};

// Abandoned gateway sessions stay PROCESSING forever. A pending
// payment older than this is treated as expired so the customer
// can retry instead of being blocked indefinitely.
const PENDING_PAYMENT_EXPIRY_MS = 30 * 60 * 1000;

const isStalePendingPayment = (createdAt: unknown): boolean => {
    if (!createdAt) {
        return false;
    }

    const createdTime = new Date(createdAt as string).getTime();

    return (
        Number.isFinite(createdTime) &&
        Date.now() - createdTime > PENDING_PAYMENT_EXPIRY_MS
    );
};


// Verify and process successful payment
export const processVerifiedPayment = async (
    valId: string
): Promise<ProcessedPayment> => {
    if (typeof valId !== "string" || !valId.trim()) {
        throw new Error("Validation ID is required!");
    }

    const validation =
        (await validatePayment(valId)) as GatewayValidation;

    if (
        !validation ||
        !["VALID", "VALIDATED"].includes(
            String(validation.status).toUpperCase()
        )
    ) {
        throw new Error("Payment verification failed!");
    }

    if (
        !validation.tran_id ||
        !validation.val_id ||
        validation.val_id !== valId ||
        validation.amount === undefined ||
        validation.amount === null ||
        validation.currency?.toUpperCase() !== "BDT"
    ) {
        throw new Error("Invalid payment validation response!");
    }

    const gatewayAmountNumber = Number(validation.amount);

    if (
        !Number.isFinite(gatewayAmountNumber) ||
        gatewayAmountNumber <= 0
    ) {
        throw new Error("Invalid gateway payment amount!");
    }

    const session = await mongoose.startSession();

    try {
        let processedPayment: ProcessedPayment | null = null;

        await session.withTransaction(async () => {
            const payment = await Payment.findOne({
                transactionId: validation.tran_id,
            }).session(session);

            if (!payment) {
                throw new Error("Payment transaction not found!");
            }

            // Idempotency: already processed payment
            if (payment.status === "PAID") {
                processedPayment = {
                    status: "PAID",
                    transactionId: payment.transactionId,
                };

                return;
            }

            if (payment.status !== "PENDING") {
                throw new Error("Payment is no longer pending!");
            }

            // Verify stored amount
            const storedAmountNumber = Number(payment.amount);

            if (
                !Number.isFinite(storedAmountNumber) ||
                storedAmountNumber <= 0
            ) {
                throw new Error("Invalid stored payment amount!");
            }

            // Compare amounts in paisa
            const gatewayAmount = Math.round(
                gatewayAmountNumber * 100
            );

            const storedAmount = Math.round(
                storedAmountNumber * 100
            );

            if (
                gatewayAmount !== storedAmount ||
                validation.currency.toUpperCase() !==
                String(payment.currency).toUpperCase()
            ) {
                throw new Error(
                    "Payment amount or currency mismatch!"
                );
            }

            // Update WasteRequest first
            const updatedRequest =
                await WasteRequest.findOneAndUpdate(
                    {
                        _id: payment.wasteRequest,
                        status: "AWAITING_PAYMENT",
                        paymentStatus: "PENDING",
                    },
                    {
                        $set: {
                            status: "PAID",
                            paymentStatus: "PAID",
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

            if (!updatedRequest) {
                throw new Error(
                    "Waste request is not eligible for payment!"
                );
            }

            // Update Payment in the same transaction
            const updatedPayment =
                await Payment.findOneAndUpdate(
                    {
                        _id: payment._id,
                        status: "PENDING",
                    },
                    {
                        $set: {
                            status: "PAID",
                            validationId: validation.val_id,
                            bankTransactionId:
                                validation.bank_tran_id,
                            gatewayResponse: validation,
                            paidAt: new Date(),
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

            if (!updatedPayment) {
                throw new Error(
                    "Payment status could not be updated!"
                );
            }

            processedPayment = {
                status: "PAID",
                transactionId: updatedPayment.transactionId,
            };
        });

        if (!processedPayment) {
            throw new Error("Payment processing failed!");
        }

        return processedPayment;
    } finally {
        await session.endSession();
    }
};


// Mark payment as failed after gateway confirmation
const markPaymentFailed = async (
    transactionId: string,
    failureReason: string = "Payment failed at gateway"
): Promise<void> => {
    const session = await mongoose.startSession();

    try {
        await session.withTransaction(async () => {
            const payment = await Payment.findOne({
                transactionId,
                status: "PENDING",
            }).session(session);

            if (!payment) {
                return;
            }

            // Update request first and verify the result
            const updatedRequest =
                await WasteRequest.updateOne(
                    {
                        _id: payment.wasteRequest,
                        status: "AWAITING_PAYMENT",
                        paymentStatus: "PENDING",
                    },
                    {
                        $set: {
                            paymentStatus: "FAILED",
                        },
                    },
                    { session }
                );

            if (updatedRequest.modifiedCount !== 1) {
                throw new Error(
                    "Waste request payment status could not be updated!"
                );
            }

            // Update payment only after request update succeeds
            const updatedPayment = await Payment.updateOne(
                {
                    _id: payment._id,
                    status: "PENDING",
                },
                {
                    $set: {
                        status: "FAILED",
                        failedAt: new Date(),
                        failureReason,
                    },
                },
                { session }
            );

            if (updatedPayment.modifiedCount !== 1) {
                throw new Error(
                    "Payment status could not be updated!"
                );
            }
        });
    } finally {
        await session.endSession();
    }
};


// Reconcile pending payment with SSLCommerz
export const reconcilePendingPayment = async (
    payment: PendingPayment
): Promise<ReconciliationResult> => {
    const pendingResult: ReconciliationResult = {
        status: "PENDING",
        transactionId: payment.transactionId,
    };

    try {
        // Check current database status first
        const currentPayment = await Payment.findOne({
            transactionId: payment.transactionId,
        }).select("status transactionId createdAt");

        if (!currentPayment) {
            return pendingResult;
        }

        if (
            currentPayment.status === "PAID" ||
            currentPayment.status === "FAILED"
        ) {
            return {
                status: currentPayment.status,
                transactionId: currentPayment.transactionId,
            };
        }

        if (currentPayment.status !== "PENDING") {
            return pendingResult;
        }

        // Mark payment as failed and report the latest database status
        const failAndReport = async (
            reason?: string
        ): Promise<ReconciliationResult> => {
            await markPaymentFailed(payment.transactionId, reason);

            const latestPayment = await Payment.findOne({
                transactionId: payment.transactionId,
            }).select("status transactionId");

            return {
                status:
                    latestPayment?.status === "FAILED"
                        ? "FAILED"
                        : latestPayment?.status === "PAID"
                            ? "PAID"
                            : "PENDING",
                transactionId: payment.transactionId,
            };
        };

        // Query SSLCommerz
        const result =
            (await queryTransaction(
                payment.transactionId
            )) as GatewayTransactionResponse;

        if (!result || result.APIConnect !== "DONE") {
            return pendingResult;
        }

        const transactions = Array.isArray(result.element)
            ? result.element
            : [];

        const transaction = transactions.find(
            (item) =>
                item.tran_id === payment.transactionId
        );

        if (!transaction) {
            // Gateway has no record of this transaction. Only expire
            // it once it is stale, to avoid discarding a payment that
            // is still being registered at the gateway.
            if (isStalePendingPayment(currentPayment.createdAt)) {
                return await failAndReport(
                    "Payment session expired at gateway"
                );
            }

            return pendingResult;
        }

        const gatewayStatus = String(
            transaction.status || ""
        ).toUpperCase();

        // Verify successful transaction again
        if (
            ["VALID", "VALIDATED"].includes(gatewayStatus) &&
            transaction.val_id
        ) {
            const processedPayment =
                await processVerifiedPayment(transaction.val_id);

            return {
                status: processedPayment.status,
                transactionId: processedPayment.transactionId,
            };
        }

        // Mark failed only after gateway confirmation, or when an
        // abandoned PROCESSING/UNATTEMPTED session has gone stale.
        // PROCESSING never resolves on its own when the customer
        // abandons the gateway page, so without the expiry check
        // the customer would be blocked from paying forever.
        const gatewayConfirmedFailure = ["FAILED", "CANCELLED"].includes(
            gatewayStatus
        );
        const isAbandonedStatus = ["PROCESSING", "UNATTEMPTED"].includes(
            gatewayStatus
        );
        const isExpired = isStalePendingPayment(currentPayment.createdAt);

        if (gatewayConfirmedFailure || (isAbandonedStatus && isExpired)) {
            return await failAndReport(
                gatewayConfirmedFailure
                    ? undefined
                    : "Payment session expired at gateway"
            );
        }

        // Unknown or pending gateway status
        return pendingResult;
    } catch (error) {
        console.error(
            `Payment reconciliation failed: ${payment.transactionId} `,
            error
        );

        // Never change payment status because of API/network errors
        return pendingResult;
    }
};

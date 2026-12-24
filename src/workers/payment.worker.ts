import Payment from "../models/payment.model.js";

import {
    reconcilePendingPayment,
} from "../services/payment.service.js";

// Manual payment reconciliation (Fallback)
export const reconcilePaymentManually = async (
    transactionId: string
) => {
    try {
        if (!transactionId?.trim()) {
            throw new Error("Transaction ID is required!");
        }

        const payment = await Payment.findOne({
            transactionId,
        });

        if (!payment) {
            throw new Error("Payment record not found!");
        }

        // No reconciliation needed for completed states
        if (payment.status !== "PENDING") {
            return {
                transactionId: payment.transactionId,
                status: payment.status,
            };
        }

        // Reconcile pending transaction with SSLCommerz
        return await reconcilePendingPayment(payment);

    } catch (error) {
        console.error(
            `Payment reconciliation failed for ${transactionId}:`,
            error
        );

        throw error;
    }
};
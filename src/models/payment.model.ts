import mongoose, { Schema } from "mongoose";

const paymentSchema = new Schema(
    {
        wasteRequest: {
            type: Schema.Types.ObjectId,
            ref: "WasteRequest",
            required: true,
            index: true,
        },

        customer: {
            type: String,
            required: true,
            index: true,
        },

        transactionId: {
            type: String,
            required: true,
            unique: true,
        },

        amount: {
            type: Number,
            required: true,
            min: 0,
        },

        currency: {
            type: String,
            default: "BDT",
        },

        status: {
            type: String,
            enum: ["PENDING", "PAID", "FAILED"],
            default: "PENDING",
            index: true,
        },

        gateway: {
            type: String,
            default: "SSLCOMMERZ",
        },

        validationId: {
            type: String,
        },

        bankTransactionId: {
            type: String,
        },

        gatewayResponse: {
            type: Schema.Types.Mixed,
        },

        // Raw gateway-originated success/IPN callback body, stored
        // on receipt so reconciliation can reuse it as evidence.
        callbackResponse: {
            type: Schema.Types.Mixed,
        },

        paidAt: {
            type: Date,
        },

        failedAt: {
            type: Date,
        },

        failureReason: {
            type: String,
        },

        reconciliationLockId: {
            type: String,
            default: null,
        },

        reconciliationLockUntil: {
            type: Date,
            default: null,
        },

        receiptNumber: {
            type: String,
            unique: true,
            sparse: true,
        },
    },
    {
        timestamps: true,
    }
);


// Prevent multiple PENDING payments for the same request
paymentSchema.index(
    {
        wasteRequest: 1,
    },
    {
        unique: true,
        partialFilterExpression: {
            status: "PENDING",
        },
        name: "unique_pending_payment_per_request",
    }
);


// Prevent multiple PAID payments for the same request
paymentSchema.index(
    {
        wasteRequest: 1,
    },
    {
        unique: true,
        partialFilterExpression: {
            status: "PAID",
        },
        name: "unique_paid_payment_per_request",
    }
);

paymentSchema.index({
    status: 1,
    reconciliationLockUntil: 1,
});


const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
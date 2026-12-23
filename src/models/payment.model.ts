import mongoose, { Schema } from "mongoose";

const paymentSchema = new Schema(
    {
        wasteRequest: {
            type: Schema.Types.ObjectId,
            ref: "WasteRequest",
            required: true,
        },

        customer: {
            type: String,
            required: true,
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

        paidAt: {
            type: Date,
        },
    },
    {
        timestamps: true,
    }
);

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
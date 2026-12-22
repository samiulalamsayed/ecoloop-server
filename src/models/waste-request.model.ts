import mongoose, { Schema } from "mongoose";

const wasteRequestItemSchema = new Schema(
    {
        category: {
            type: Schema.Types.ObjectId,
            ref: "WasteCategory",
            required: true,
        },

        categoryName: {
            type: String,
            required: true,
        },

        estimatedWeight: {
            type: Number,
            required: true,
            min: 0,
        },

        actualWeight: {
            type: Number,
            min: 0,
        },

        pricePerKg: {
            type: Number,
            required: true,
            min: 0,
        },

        description: {
            type: String,
        },

        image: {
            type: String,
        },

        // Recycling Information
        recyclableWeight: {
            type: Number,
            min: 0,
        },

        nonRecyclableWeight: {
            type: Number,
            min: 0,
        },

        recyclingCenter: {
            type: Schema.Types.ObjectId,
            ref: "RecyclingCenter",
        },

        processingNotes: {
            type: String,
            trim: true,
        },

        processingStatus: {
            type: String,
            enum: ["PENDING", "PROCESSED"],
            default: "PENDING",
        },
    },
    {
        _id: false,
    }
);

const wasteRequestSchema = new Schema(
    {
        requestNumber: {
            type: String,
            required: true,
            unique: true,
        },

        customer: {
            type: String,
            required: true,
        },

        items: {
            type: [wasteRequestItemSchema],
            required: true,
            validate: {
                validator: (items: unknown[]) => items.length > 0,
                message: "At least one waste category is required.",
            },
        },

        pickupAddress: {
            type: String,
            required: true,
        },

        contactPhone: {
            type: String,
            required: true,
            trim: true,
        },

        city: {
            type: String,
            required: true,
        },

        preferredPickupDate: {
            type: Date,
            required: true,
        },

        preferredTimeSlot: {
            type: String,
            required: true,
        },

        additionalInstructions: {
            type: String,
        },

        assignedOperator: {
            type: String,
            default: null,
        },

        scheduledPickupDate: {
            type: Date,
        },

        scheduledTimeSlot: {
            type: String,
        },

        estimatedFee: {
            type: Number,
            required: true,
            min: 0,
        },

        finalFee: {
            type: Number,
            min: 0,
        },

        status: {
            type: String,
            enum: [
                "REQUESTED",
                "APPROVED",
                "REJECTED",
                "SCHEDULED",
                "COLLECTED",
                "AWAITING_PAYMENT",
                "PAID",
                "COMPLETED",
                "CANCELLED",
            ],
            default: "REQUESTED",
        },

        paymentStatus: {
            type: String,
            enum: ["UNPAID", "PAID", "FAILED", "CANCELLED"],
            default: "UNPAID",
        },

        rejectionReason: {
            type: String,
        },

        collectionProof: {
            type: String,
        },

        collectionNotes: {
            type: String,
        },

        collectionDate: {
            type: Date,
        },
    },
    {
        timestamps: true,
    }
);

const WasteRequest = mongoose.model(
    "WasteRequest",
    wasteRequestSchema
);

export default WasteRequest;

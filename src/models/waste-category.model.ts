import mongoose, { Schema } from "mongoose";

const wasteCategorySchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        description: {
            type: String,
            required: true,
        },

        image: {
            type: String,
            required: true,
        },

        pricePerKg: {
            type: Number,
            required: true,
            min: 0,
        },

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

const WasteCategory = mongoose.model(
    "WasteCategory",
    wasteCategorySchema
);

export default WasteCategory;
import mongoose, { Schema } from "mongoose";

const serviceAreaSchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            unique: true,
        },

        city: {
            type: String,
            required: true,
            trim: true,
        },

        description: {
            type: String,
            required: true,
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

const ServiceArea = mongoose.model(
    "ServiceArea",
    serviceAreaSchema
);

export default ServiceArea;
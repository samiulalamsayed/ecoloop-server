import mongoose, { Schema, type InferSchemaType } from "mongoose";

const recyclingCenterSchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        address: {
            type: String,
            required: true,
            trim: true,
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

type RecyclingCenterType = InferSchemaType<
    typeof recyclingCenterSchema
>;

const RecyclingCenter =
    mongoose.models.RecyclingCenter as
    | mongoose.Model<RecyclingCenterType>
    | undefined ??
    mongoose.model<RecyclingCenterType>(
        "RecyclingCenter",
        recyclingCenterSchema
    );

export default RecyclingCenter;
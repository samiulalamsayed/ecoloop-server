import type { Request, Response, NextFunction } from "express";
import { Readable } from "stream";
import { db } from "../config/auth.js";
import cloudinary from "../config/cloudinary.js";

// Find BetterAuth user by ID
const getUserFilter = (userId: string) => ({
    $or: [
        { id: userId },
        {
            $expr: {
                $eq: [{ $toString: "$_id" }, userId],
            },
        },
    ],
});

// Get logged-in user's profile
export const getMyProfile = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const userId = res.locals.user.id;

        const user = await db.collection("user").findOne(
            getUserFilter(userId),
            {
                projection: {
                    name: 1,
                    email: 1,
                    image: 1,
                    phoneNumber: 1,
                    role: 1,
                },
            }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User profile not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Profile retrieved successfully!",
            data: {
                name: user.name || "",
                email: user.email || "",
                image: user.image || "",
                phoneNumber: user.phoneNumber || "",
                role: user.role || "customer",
            },
        });
    } catch (error) {
        next(error);
    }
};


// Update logged-in user's profile
export const updateMyProfile = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const userId = res.locals.user.id;
        const { name, phoneNumber } = req.body;

        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({
                success: false,
                message: "Valid name is required!",
            });
        }

        const updateData: Record<string, unknown> = {
            name: name.trim(),
            updatedAt: new Date(),
        };

        if (phoneNumber !== undefined) {
            if (typeof phoneNumber !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Invalid phone number!",
                });
            }

            const normalizedPhone = phoneNumber.trim();

            if (
                normalizedPhone &&
                !/^01[3-9]\d{8}$/.test(normalizedPhone)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please enter a valid Bangladeshi phone number.",
                });
            }

            updateData.phoneNumber = normalizedPhone;
        }

        const result = await db.collection("user").updateOne(
            getUserFilter(userId),
            {
                $set: updateData,
            }
        );

        if (result.matchedCount === 0) {
            return res.status(404).json({
                success: false,
                message: "User profile not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Profile updated successfully!",
            data: {
                name: name.trim(),
            },
        });
    } catch (error) {
        next(error);
    }
};

// Upload profile picture
export const uploadMyProfileImage = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const userId = res.locals.user.id;

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select an image!",
            });
        }

        const user = await db.collection("user").findOne(
            getUserFilter(userId),
            {
                projection: {
                    _id: 1,
                    id: 1,
                },
            }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User profile not found!",
            });
        }

        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "ecoloop/users",
                resource_type: "image",
            },
            async (error, result) => {
                try {
                    if (error || !result) {
                        return res.status(500).json({
                            success: false,
                            message: "Profile image upload failed!",
                        });
                    }

                    const updateResult = await db.collection("user").updateOne(
                        getUserFilter(userId),
                        {
                            $set: {
                                image: result.secure_url,
                                updatedAt: new Date(),
                            },
                        }
                    );

                    if (updateResult.matchedCount === 0) {
                        return res.status(404).json({
                            success: false,
                            message: "User profile not found!",
                        });
                    }

                    res.status(200).json({
                        success: true,
                        message: "Profile picture updated successfully!",
                        data: {
                            imageUrl: result.secure_url,
                        },
                    });
                } catch (error) {
                    next(error);
                }
            }
        );

        Readable.from(req.file.buffer).pipe(stream);
    } catch (error) {
        next(error);
    }
};
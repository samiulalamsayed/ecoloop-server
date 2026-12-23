import type { Request, Response, NextFunction } from "express";
import { Readable } from "stream";
import cloudinary from "../config/cloudinary.js";

export const uploadCategoryImage = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "Please select an image!",
            });
        }

        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "ecoloop/categories",
                resource_type: "image",
            },
            (error, result) => {
                if (error || !result) {
                    return res.status(500).json({
                        success: false,
                        message: "Image upload failed!",
                    });
                }

                res.status(200).json({
                    success: true,
                    message: "Category image uploaded successfully!",
                    data: {
                        imageUrl: result.secure_url,
                    },
                });
            }
        );

        Readable.from(req.file.buffer).pipe(stream);
    } catch (error) {
        next(error);
    }
};
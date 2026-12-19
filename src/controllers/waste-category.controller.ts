import type { Request, Response, NextFunction } from "express";
import WasteCategory from "../models/waste-category.model.js";
import WasteRequest from "../models/waste-request.model.js";

// Create Waste Category
export const createWasteCategory = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { name, description, image, pricePerKg, isActive } = req.body;

        const category = await WasteCategory.create({
            name,
            description,
            image,
            pricePerKg,
            isActive,
        });

        res.status(201).json({
            success: true,
            message: "Waste category created successfully!",
            data: category,
        });
    } catch (error) {
        next(error);
    }
};

// Get All Waste Categories
export const getAllWasteCategories = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const categories = await WasteCategory.find().sort({
            createdAt: -1,
        });

        res.status(200).json({
            success: true,
            message: "Waste categories retrieved successfully!",
            data: categories,
        });
    } catch (error) {
        next(error);
    }
};

// Get Single Waste Category
export const getSingleWasteCategory = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        const category = await WasteCategory.findById(id);

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Waste category not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Waste category retrieved successfully!",
            data: category,
        });
    } catch (error) {
        next(error);
    }
};

// Update Waste Category
export const updateWasteCategory = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        const category = await WasteCategory.findByIdAndUpdate(
            id,
            req.body,
            {
                new: true,
                runValidators: true,
            }
        );

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Waste category not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Waste category updated successfully!",
            data: category,
        });
    } catch (error) {
        next(error);
    }
};

// Delete Waste Category
export const deleteWasteCategory = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        const category = await WasteCategory.findById(id);

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Waste category not found!",
            });
        }

        // Check whether the category is used in collection requests
        const isUsed = await WasteRequest.exists({
            "items.category": category._id,
        });

        if (isUsed) {
            category.isActive = false;
            await category.save();

            return res.status(200).json({
                success: true,
                message:
                    "Category is already used in collection records. It has been deactivated instead of deleted.",
                data: category,
            });
        }

        await category.deleteOne();

        res.status(200).json({
            success: true,
            message: "Waste category deleted successfully!",
            data: category,
        });
    } catch (error) {
        next(error);
    }
};
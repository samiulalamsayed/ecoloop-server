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

// Get All Waste Categories with Search, Filter & Pagination
export const getAllWasteCategories = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const {
            search = "",
            status = "active",
            page = "1",
            limit = "10",
        } = req.query;

        const currentPage = Math.max(1, Number(page) || 1);
        const perPage = Math.max(1, Number(limit) || 10);
        const skip = (currentPage - 1) * perPage;

        // Search by category name and description
        const query: Record<string, unknown> = {};

        if (typeof search === "string" && search.trim()) {
            query.$or = [
                { name: { $regex: search.trim(), $options: "i" } },
                { description: { $regex: search.trim(), $options: "i" } },
            ];
        }

        // Filter by active status
        if (status === "active") {
            query.isActive = true;
        } else if (status === "inactive") {
            query.isActive = false;
        }

        const [categories, totalCategories] = await Promise.all([
            WasteCategory.find(query)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(perPage),

            WasteCategory.countDocuments(query),
        ]);

        res.status(200).json({
            success: true,
            message: "Waste categories retrieved successfully!",
            data: categories,
            pagination: {
                currentPage,
                perPage,
                totalCategories,
                totalPages: Math.ceil(totalCategories / perPage),
                hasNextPage: currentPage * perPage < totalCategories,
                hasPrevPage: currentPage > 1,
            },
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
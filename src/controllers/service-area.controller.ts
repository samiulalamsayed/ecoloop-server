import type { Request, Response, NextFunction } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../config/auth.js";
import ServiceArea from "../models/service-area.model.js";
import WasteRequest from "../models/waste-request.model.js";

// Create Service Area
export const createServiceArea = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const area = await ServiceArea.create(req.body);

        res.status(201).json({
            success: true,
            message: "Service area created successfully!",
            data: area,
        });
    } catch (error) {
        next(error);
    }
};

// Get All Service Areas
export const getAllServiceAreas = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        let effectiveStatus =
            typeof req.query.status === "string"
                ? req.query.status
                : undefined;

        if (!effectiveStatus) {
            // Public callers only see active areas by default;
            // signed-in admins see all areas for management.
            try {
                const session = await auth.api.getSession({
                    headers: fromNodeHeaders(req.headers),
                });
                effectiveStatus =
                    session?.user?.role === "admin"
                        ? "all"
                        : "active";
            } catch {
                effectiveStatus = "active";
            }
        }

        const query: Record<string, unknown> = {};

        if (effectiveStatus === "active") {
            query.isActive = true;
        } else if (effectiveStatus === "inactive") {
            query.isActive = false;
        }

        const areas = await ServiceArea.find(query).sort({
            createdAt: -1,
        });

        res.status(200).json({
            success: true,
            message: "Service areas retrieved successfully!",
            data: areas,
        });
    } catch (error) {
        next(error);
    }
};

// Get Single Service Area
export const getSingleServiceArea = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        const area = await ServiceArea.findById(id);

        if (!area) {
            return res.status(404).json({
                success: false,
                message: "Service area not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Service area retrieved successfully!",
            data: area,
        });
    } catch (error) {
        next(error);
    }
};

// Update Service Area
export const updateServiceArea = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        const area = await ServiceArea.findByIdAndUpdate(
            id,
            req.body,
            {
                new: true,
                runValidators: true,
            }
        );

        if (!area) {
            return res.status(404).json({
                success: false,
                message: "Service area not found!",
            });
        }

        res.status(200).json({
            success: true,
            message: "Service area updated successfully!",
            data: area,
        });
    } catch (error) {
        next(error);
    }
};

// Delete Service Area
export const deleteServiceArea = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const { id } = req.params;

        const area = await ServiceArea.findById(id);

        if (!area) {
            return res.status(404).json({
                success: false,
                message: "Service area not found!",
            });
        }

        // Check whether this area has existing collection requests
        const hasRequests = await WasteRequest.exists({
            city: area.name,
        });

        if (hasRequests) {
            return res.status(400).json({
                success: false,
                message:
                    "Cannot delete this service area because collection requests already exist!",
            });
        }

        await area.deleteOne();

        return res.status(200).json({
            success: true,
            message: "Service area deleted successfully!",
            data: area,
        });
    } catch (error) {
        next(error);
    }
};
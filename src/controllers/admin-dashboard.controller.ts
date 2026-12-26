import { Request, Response, NextFunction } from "express";
import WasteRequest from "../models/waste-request.model.js";
import Operator from "../models/operator.model.js";

export const getAdminDashboardStats = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        // BetterAuth users collection
        const db = (await import("mongoose")).default.connection.db;

        if (!db) {
            return res.status(500).json({
                success: false,
                message: "Database connection not found!",
            });
        }

        const usersCollection = db.collection("user");

        // User statistics
        const totalCustomers = await usersCollection.countDocuments({
            role: "customer",
        });

        const totalOperators = await Operator.countDocuments();

        // Request statistics
        const totalRequests = await WasteRequest.countDocuments();

        const pendingRequests = await WasteRequest.countDocuments({
            status: "REQUESTED",
        });

        const scheduledPickups = await WasteRequest.countDocuments({
            status: "SCHEDULED",
        });

        const completedRequests = await WasteRequest.countDocuments({
            status: "COMPLETED",
        });

        // Waste statistics
        const wasteStats = await WasteRequest.aggregate([
            { $unwind: "$items" },
            {
                $group: {
                    _id: null,
                    totalWasteCollected: {
                        $sum: { $ifNull: ["$items.actualWeight", 0] },
                    },
                    totalRecycledWaste: {
                        $sum: { $ifNull: ["$items.recyclableWeight", 0] },
                    },
                },
            },
        ]);

        // Revenue statistics
        const revenueStats = await WasteRequest.aggregate([
            {
                $match: {
                    paymentStatus: "PAID",
                },
            },
            {
                $group: {
                    _id: null,
                    totalRevenue: {
                        $sum: { $ifNull: ["$finalFee", 0] },
                    },
                },
            },
        ]);

        res.status(200).json({
            success: true,
            message: "Admin dashboard statistics retrieved successfully!",
            data: {
                totalCustomers,
                totalOperators,
                totalRequests,
                pendingRequests,
                scheduledPickups,
                completedRequests,
                totalWasteCollected:
                    wasteStats[0]?.totalWasteCollected ?? 0,
                totalRecycledWaste:
                    wasteStats[0]?.totalRecycledWaste ?? 0,
                totalRevenue:
                    revenueStats[0]?.totalRevenue ?? 0,
            },
        });
    } catch (error) {
        next(error);
    }
};

export const getAdminDashboardAnalytics = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        // Monthly Collection Requests (Last 6 Months)
        const monthlyRequests = await WasteRequest.aggregate([
            {
                $match: {
                    createdAt: {
                        $gte: new Date(
                            new Date().getFullYear(),
                            new Date().getMonth() - 5,
                            1
                        ),
                    },
                },
            },
            {
                $group: {
                    _id: {
                        year: { $year: "$createdAt" },
                        month: { $month: "$createdAt" },
                    },
                    total: { $sum: 1 },
                },
            },
            { $sort: { "_id.year": 1, "_id.month": 1 } },
        ]);

        // Monthly Revenue (Last 6 Months)
        const monthlyRevenue = await WasteRequest.aggregate([
            {
                $match: {
                    paymentStatus: "PAID",
                    createdAt: {
                        $gte: new Date(
                            new Date().getFullYear(),
                            new Date().getMonth() - 5,
                            1
                        ),
                    },
                },
            },
            {
                $group: {
                    _id: {
                        year: { $year: "$createdAt" },
                        month: { $month: "$createdAt" },
                    },
                    revenue: { $sum: "$finalFee" },
                },
            },
            { $sort: { "_id.year": 1, "_id.month": 1 } },
        ]);

        // Waste Category Distribution
        const wasteCategoryDistribution = await WasteRequest.aggregate([
            { $unwind: "$items" },
            {
                $group: {
                    _id: "$items.categoryName",
                    totalWeight: {
                        $sum: { $ifNull: ["$items.actualWeight", 0] },
                    },
                },
            },
            { $sort: { totalWeight: -1 } },
        ]);

        // Recycled vs Non-Recycled Waste
        const recyclingStats = await WasteRequest.aggregate([
            { $unwind: "$items" },
            {
                $group: {
                    _id: null,
                    totalWaste: {
                        $sum: { $ifNull: ["$items.actualWeight", 0] },
                    },
                    recycledWaste: {
                        $sum: { $ifNull: ["$items.recyclableWeight", 0] },
                    },
                },
            },
            {
                $project: {
                    _id: 0,
                    recycledWaste: 1,
                    nonRecycledWaste: {
                        $subtract: ["$totalWaste", "$recycledWaste"],
                    },
                },
            },
        ]);

        // Collection Request Status Distribution
        const requestStatusDistribution = await WasteRequest.aggregate([
            {
                $group: {
                    _id: "$status",
                    total: { $sum: 1 },
                },
            },
            { $sort: { total: -1 } },
        ]);

        // Monthly Waste Collection (Last 6 Months)
        const monthlyWaste = await WasteRequest.aggregate([
            {
                $match: {
                    createdAt: {
                        $gte: new Date(
                            new Date().getFullYear(),
                            new Date().getMonth() - 5,
                            1
                        ),
                    },
                },
            },
            { $unwind: "$items" },
            {
                $group: {
                    _id: {
                        year: { $year: "$createdAt" },
                        month: { $month: "$createdAt" },
                    },
                    totalWeight: {
                        $sum: { $ifNull: ["$items.actualWeight", 0] },
                    },
                },
            },
            { $sort: { "_id.year": 1, "_id.month": 1 } },
        ]);

        // Area-wise Collection Statistics (city stores area name)
        const areaWiseStats = await WasteRequest.aggregate([
            { $unwind: "$items" },
            {
                $group: {
                    _id: "$city",
                    requestIds: { $addToSet: "$_id" },
                    totalWeight: {
                        $sum: { $ifNull: ["$items.actualWeight", 0] },
                    },
                },
            },
            {
                $project: {
                    _id: 0,
                    city: "$_id",
                    totalRequests: { $size: "$requestIds" },
                    totalWeight: 1,
                },
            },
            { $sort: { totalWeight: -1 } },
        ]);

        // Recycling Center Performance
        const recyclingCenterPerformance = await WasteRequest.aggregate([
            { $unwind: "$items" },
            {
                $match: {
                    "items.recyclingCenter": {
                        $exists: true,
                        $ne: null,
                    },
                },
            },
            {
                $group: {
                    _id: "$items.recyclingCenter",
                    totalRecycled: {
                        $sum: {
                            $ifNull: ["$items.recyclableWeight", 0],
                        },
                    },
                    processedItems: { $sum: 1 },
                },
            },
            {
                $lookup: {
                    from: "recyclingcenters",
                    localField: "_id",
                    foreignField: "_id",
                    as: "center",
                },
            },
            { $unwind: "$center" },
            {
                $project: {
                    _id: 0,
                    centerId: "$_id",
                    centerName: "$center.name",
                    totalRecycled: 1,
                    processedItems: 1,
                },
            },
            { $sort: { totalRecycled: -1 } },
        ]);

        res.status(200).json({
            success: true,
            message: "Admin dashboard analytics retrieved successfully!",
            data: {
                monthlyRequests,
                monthlyRevenue,
                wasteCategoryDistribution,
                recyclingStats: recyclingStats[0] ?? {
                    recycledWaste: 0,
                    nonRecycledWaste: 0,
                },
                requestStatusDistribution,
                monthlyWaste,
                areaWiseStats,
                recyclingCenterPerformance,
            },
        });
    } catch (error) {
        next(error);
    }
};
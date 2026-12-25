import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";
import connectDB from "./config/db.js";

import userRouter from "./routes/user.routes.js";
import adminRouter from "./routes/admin.routes.js";
import wasteCategoryRouter from "./routes/waste-category.routes.js";
import serviceAreaRouter from "./routes/service-area.routes.js";
import wasteRequestRouter from "./routes/waste-request.routes.js";
import operatorRouter from "./routes/operator.routes.js";
import recyclingRoutes from "./routes/recycling.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import paymentRouter from "./routes/payment.routes.js";
import adminPaymentRoutes from "./routes/admin-payment.routes.js";
import notificationRoutes from "./routes/notification.routes.js";

const app = express();

// CORS Configuration
const allowedOrigins = [
    "http://localhost:3000",
    ...(process.env.CLIENT_URL
        ? process.env.CLIENT_URL.split(",").map((url) => url.trim())
        : []),
];

app.use(
    cors({
        origin: allowedOrigins,
        credentials: true,
    })
);

// BetterAuth Handler
app.all("/api/auth/*splat", toNodeHandler(auth));

// Body Parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Database Connection Middleware
app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        console.error("Database connection error:", error);

        res.status(503).json({
            success: false,
            message: "Database connection unavailable!",
            data: null,
        });
    }
});

// API Routes
app.use("/api/users", userRouter);
app.use("/api/admin", adminRouter);
app.use("/api/waste-categories", wasteCategoryRouter);
app.use("/api/service-areas", serviceAreaRouter);
app.use("/api/waste-requests", wasteRequestRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/operators", operatorRouter);
app.use("/api/recycling", recyclingRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/admin/payments", adminPaymentRoutes);
app.use("/api/notifications", notificationRoutes);

// Root Route
app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "EcoLoop API is running!",
        data: null,
    });
});

// Health Check
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "EcoLoop API is running!",
        data: null,
    });
});

export default app;

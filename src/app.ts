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

// JSON 404 for unmatched routes
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "Route not found!",
    });
});

// JSON error handler: validation/multer errors are client errors
// (400); explicit HTTP statuses on errors are honored; anything
// else is a generic 500 without leaking internals.
app.use(
    (
        err: Error & { status?: number; statusCode?: number },
        req: express.Request,
        res: express.Response,
        next: express.NextFunction
    ) => {
        let status = err.status ?? err.statusCode ?? 500;

        if (
            err.name === "ValidationError" ||
            err.name === "MulterError"
        ) {
            status = 400;
        }

        if (
            typeof status !== "number" ||
            status < 400 ||
            status > 599
        ) {
            status = 500;
        }

        if (status >= 500) {
            console.error(err);
        }

        res.status(status).json({
            success: false,
            message:
                status === 500
                    ? "Internal server error!"
                    : err.message,
        });
    }
);

export default app;

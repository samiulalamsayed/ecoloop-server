import express from "express";
import cors from "cors";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./config/auth.js";

import userRouter from "./routes/user.routes.js";
import adminRouter from "./routes/admin.routes.js";
import wasteCategoryRouter from "./routes/waste-category.routes.js";
import serviceAreaRouter from "./routes/service-area.routes.js";
import wasteRequestRouter from "./routes/waste-request.routes.js";
import operatorRouter from "./routes/operator.routes.js";
import recyclingRoutes from "./routes/recycling.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import paymentRouter from "./routes/payment.routes.js";

const app = express();

app.use(
    cors({
        origin: "http://localhost:3000",
        credentials: true,
    })
);

app.all("/api/auth/*splat", toNodeHandler(auth));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/users", userRouter);
app.use("/api/admin", adminRouter);
app.use("/api/waste-categories", wasteCategoryRouter);
app.use("/api/service-areas", serviceAreaRouter);
app.use("/api/waste-requests", wasteRequestRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/operators", operatorRouter);
app.use("/api/recycling", recyclingRoutes);
app.use("/api/uploads", uploadRoutes);

app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "EcoLoop API is running!",
        data: null,
    });
});

export default app;
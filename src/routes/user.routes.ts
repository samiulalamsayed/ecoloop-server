import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";

const router = Router();

// Get logged-in user's profile
router.get("/me", authMiddleware, (req, res) => {
    res.status(200).json({
        success: true,
        message: "User profile retrieved successfully!",
        data: res.locals.user,
    });
});

export default router;
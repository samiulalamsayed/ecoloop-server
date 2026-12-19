import { Router } from "express";
import jwtMiddleware from "../middlewares/jwt.middleware.js";

const router = Router();

// Get logged-in user's profile
router.get("/me", jwtMiddleware, (req, res) => {
    res.status(200).json({
        success: true,
        message: "User profile retrieved successfully!",
        data: res.locals.user,
    });
});

export default router;
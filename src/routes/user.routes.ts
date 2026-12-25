import { Router } from "express";
import jwtMiddleware from "../middlewares/jwt.middleware.js";
import upload from "../middlewares/upload.middleware.js";

import {
    getMyProfile,
    updateMyProfile,
    uploadMyProfileImage,
} from "../controllers/user.controller.js";

const router = Router();

// Get logged-in user's profile
router.get(
    "/me",
    jwtMiddleware,
    getMyProfile
);

// Update logged-in user's profile
router.patch(
    "/me",
    jwtMiddleware,
    updateMyProfile
);

// Upload profile picture
router.patch(
    "/me/image",
    jwtMiddleware,
    upload.single("image"),
    uploadMyProfileImage
);

export default router;
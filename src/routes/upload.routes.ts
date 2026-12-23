import { Router } from "express";
import authMiddleware from "../middlewares/auth.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import upload from "../middlewares/upload.middleware.js";
import { uploadCategoryImage } from "../controllers/upload.controller.js";

const router = Router();

router.post(
    "/category-image",
    authMiddleware,
    roleMiddleware("admin"),
    upload.single("image"),
    uploadCategoryImage
);

export default router;
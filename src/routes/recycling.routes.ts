import { Router } from "express";
import jwtMiddleware from "../middlewares/jwt.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";
import { recordRecycling, getActiveRecyclingCenters } from "../controllers/recycling.controller.js";

const router = Router();

router.get(
    "/centers",
    jwtMiddleware,
    roleMiddleware("operator"),
    getActiveRecyclingCenters
);

router.patch(
    "/:id",
    jwtMiddleware,
    roleMiddleware("operator"),
    recordRecycling
);

export default router;

import { Router } from "express";
import jwtMiddleware from "../middlewares/jwt.middleware.js";
import roleMiddleware from "../middlewares/role.middleware.js";

import {
    initiatePayment,
    paymentSuccess,
    paymentFail,
    paymentCancel,
    paymentIPN,
    getMyPayments,
    getMyPaymentDetails,
} from "../controllers/payment.controller.js";

const router = Router();

// Customer initiates payment
router.post(
    "/initiate/:requestId",
    jwtMiddleware,
    roleMiddleware("customer"),
    initiatePayment
);

router.get(
    "/",
    jwtMiddleware,
    roleMiddleware("customer"),
    getMyPayments
);

router.get(
    "/:id",
    jwtMiddleware,
    roleMiddleware("customer"),
    getMyPaymentDetails
);

// SSLCommerz callbacks
router.post("/success", paymentSuccess);
router.post("/fail", paymentFail);
router.post("/cancel", paymentCancel);
router.post("/ipn", paymentIPN);

export default router;
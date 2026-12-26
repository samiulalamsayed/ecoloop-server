import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { randomUUID } from "crypto";

import WasteRequest from "../models/waste-request.model.js";
import Payment from "../models/payment.model.js";

import {
    createPaymentSession,
} from "../services/sslcommerz.service.js";

import {
    processVerifiedPayment,
    reconcilePendingPayment,
    markPaymentFailed,
    storeGatewayCallbackEvidence,
} from "../services/payment.service.js";


const getClientUrl = (): string =>
    process.env.CLIENT_URL?.split(",")[0]?.trim().replace(/\/+$/, "") ||
    "http://localhost:3000";

const getServerUrl = (): string => {
    const configured = process.env.SERVER_URL?.trim().replace(/\/+$/, "");
    const productionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : "";

    // A localhost SERVER_URL can never receive gateway callbacks
    // (success/fail/cancel/IPN) in a deployed environment, so fall
    // back to the platform's production domain there.
    if (
        configured &&
        !(
            process.env.VERCEL_ENV &&
            /localhost|127\.0\.0\.1/.test(configured)
        )
    ) {
        return configured;
    }

    return productionUrl || configured || "http://localhost:5000";
};


// Handle failed and cancelled payment callbacks
const handleNonSuccessCallback = async (
    req: Request,
    res: Response,
    next: NextFunction,
    callbackStatus: "failed" | "cancelled"
) => {
    try {
        const transactionId = req.body.tran_id;

        if (
            typeof transactionId !== "string" ||
            !transactionId.trim()
        ) {
            return res.redirect(
                `${getClientUrl()}/dashboard/payments/result?status=${callbackStatus}`
            );
        }

        const payment = await Payment.findOne({
            transactionId,
        });

        if (!payment) {
            return res.redirect(
                `${getClientUrl()}/dashboard/payments/result?status=${callbackStatus}&transactionId=${encodeURIComponent(
                    transactionId
                )}`
            );
        }

        // Reconcile with SSLCommerz before trusting
        // the failed or cancelled callback.
        if (payment.status === "PENDING") {
            const result = await reconcilePendingPayment(payment);

            return res.redirect(
                `${getClientUrl()}/dashboard/payments/result?status=${result.status.toLowerCase()}&transactionId=${encodeURIComponent(
                    result.transactionId
                )}&paymentId=${payment._id}`
            );
        }

        // Always use the actual database status.
        return res.redirect(
            `${getClientUrl()}/dashboard/payments/result?status=${payment.status.toLowerCase()}&transactionId=${encodeURIComponent(
                payment.transactionId
            )}&paymentId=${payment._id}`
        );

    } catch (error) {
        next(error);
    }
};


// Initiate payment
export const initiatePayment = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    let payment: mongoose.HydratedDocument<any> | null = null;

    try {
        const user = res.locals.user as {
            id: string;
            name?: string;
            email?: string;
        };

        const { requestId } = req.params;

        if (
            typeof requestId !== "string" ||
            !mongoose.Types.ObjectId.isValid(requestId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        // Find customer's waste request
        const wasteRequest = await WasteRequest.findOne({
            _id: requestId,
            customer: user.id,
        });

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        // Payment is only allowed after collection
        // and final fee calculation.
        if (
            wasteRequest.status !== "AWAITING_PAYMENT" &&
            wasteRequest.status !== "COLLECTED"
        ) {
            return res.status(400).json({
                success: false,
                message: "This request is not ready for payment!",
            });
        }

        // Prevent duplicate successful payments
        if (
            wasteRequest.paymentStatus === "PAID" ||
            await Payment.exists({
                wasteRequest: wasteRequest._id,
                status: "PAID",
            })
        ) {
            return res.status(409).json({
                success: false,
                message: "This request has already been paid!",
            });
        }

        // Check existing pending payment
        const pendingPayment = await Payment.findOne({
            wasteRequest: wasteRequest._id,
            customer: user.id,
            status: "PENDING",
        });

        if (pendingPayment) {
            // Reconcile the previous transaction before
            // creating another payment session.
            const reconciledPayment =
                await reconcilePendingPayment(pendingPayment);

            if (reconciledPayment.status === "PAID") {
                return res.status(409).json({
                    success: false,
                    message: "This request has already been paid!",
                    data: {
                        transactionId:
                            reconciledPayment.transactionId,
                    },
                });
            }

            if (reconciledPayment.status === "PENDING") {
                return res.status(409).json({
                    success: false,
                    message:
                        "Your previous payment is still processing. Please try again later.",
                    data: {
                        transactionId:
                            reconciledPayment.transactionId,
                    },
                });
            }

            // If previous payment is FAILED,
            // a new payment session can be created.
        }

        // Validate final payment amount
        const amount = Number(wasteRequest.finalFee);

        if (
            !Number.isFinite(amount) ||
            amount <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment amount!",
            });
        }

        // Validate gateway credentials
        const storeId = process.env.SSLCOMMERZ_STORE_ID;
        const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD;

        if (!storeId || !storePassword) {
            return res.status(500).json({
                success: false,
                message: "Payment gateway credentials are missing!",
            });
        }

        // Generate unique transaction ID
        const transactionId = `ECO-${randomUUID()}`;

        // Create payment record before contacting gateway
        payment = await Payment.create({
            wasteRequest: wasteRequest._id,
            customer: user.id,
            transactionId,
            amount,
            currency: "BDT",
            status: "PENDING",
            gateway: "SSLCOMMERZ",
        });

        // Update request payment status. Use a direct update:
        // reconciliation above may have changed paymentStatus in
        // the database (e.g. to FAILED), so saving the stale
        // in-memory document would silently write nothing.
        await WasteRequest.updateOne(
            { _id: wasteRequest._id },
            {
                $set: {
                    paymentStatus: "PENDING",
                    // COLLECTED -> AWAITING_PAYMENT on payment start
                    status: "AWAITING_PAYMENT",
                },
            }
        );

        const serverUrl = getServerUrl();

        const paymentData: Record<string, string> = {
            total_amount: amount.toFixed(2),
            currency: "BDT",
            tran_id: transactionId,

            success_url: `${serverUrl}/api/payments/success`,
            fail_url: `${serverUrl}/api/payments/fail`,
            cancel_url: `${serverUrl}/api/payments/cancel`,
            ipn_url: `${serverUrl}/api/payments/ipn`,

            shipping_method: "NO",
            product_name: "Waste Collection Service",
            product_category: "Waste Management",
            product_profile: "general",

            cus_name: user.name || "EcoLoop Customer",
            cus_email: user.email || "customer@example.com",
            cus_add1: wasteRequest.pickupAddress,
            cus_city: wasteRequest.city,
            cus_postcode: "1200",
            cus_country: "Bangladesh",
            cus_phone: wasteRequest.contactPhone,

            value_a: transactionId,
            value_b: wasteRequest._id.toString(),
            value_c: user.id,
        };

        // Create SSLCommerz payment session
        const gatewayData = await createPaymentSession(paymentData);

        // Store gateway response
        payment.gatewayResponse = gatewayData;
        await payment.save();

        return res.status(200).json({
            success: true,
            message: "Payment session created successfully!",
            data: {
                transactionId,
                amount,
                currency: "BDT",
                gatewayUrl: gatewayData.GatewayPageURL,
            },
        });

    } catch (error) {
        /*
         * IMPORTANT:
         * Do not mark the payment as FAILED here, except when
         * SSLCommerz definitively rejected session creation
         * (parsed FAILED response): then no payable transaction
         * exists at the gateway, so failing the record is safe
         * and lets the customer retry.
         *
         * A network timeout or connection error does not
         * guarantee that SSLCommerz failed to create the
         * payment session.
         *
         * Keep the payment PENDING so it can be reconciled
         * using the transaction ID when the customer retries.
         */
        if (
            payment &&
            (error as { gatewayDefinitiveFailure?: boolean })
                ?.gatewayDefinitiveFailure
        ) {
            await markPaymentFailed(payment.transactionId).catch(
                (markError) =>
                    console.error(
                        "Failed to mark rejected session as FAILED:",
                        markError
                    )
            );
        }

        next(error);
    }
};


// Check customer's request payment status
export const checkRequestPaymentStatus = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user as {
            id: string;
        };

        const { requestId } = req.params;

        if (
            typeof requestId !== "string" ||
            !mongoose.Types.ObjectId.isValid(requestId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID!",
            });
        }

        const wasteRequest = await WasteRequest.findOne({
            _id: requestId,
            customer: user.id,
        });

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        // Status endpoint only reads database state.
        // Gateway reconciliation happens when customer
        // initiates payment again.

        return res.status(200).json({
            success: true,
            message: "Payment status fetched successfully!",
            data: {
                requestStatus: wasteRequest.status,
                paymentStatus: wasteRequest.paymentStatus,
            },
        });

    } catch (error) {
        next(error);
    }
};


// Success callback
export const paymentSuccess = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const valId = req.body.val_id;

        if (
            typeof valId !== "string" ||
            !valId.trim()
        ) {
            throw new Error("Validation ID is missing!");
        }

        // Store gateway-originated evidence for reconciliation
        await storeGatewayCallbackEvidence(req.body?.tran_id, req.body);

        // Verify payment directly with SSLCommerz
        const payment = await processVerifiedPayment(valId);

        return res.redirect(
            `${getClientUrl()}/dashboard/payments/result?status=success&transactionId=${encodeURIComponent(
                payment.transactionId
            )}`
        );

    } catch (error) {
        next(error);
    }
};


// Failed callback
export const paymentFail = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    return handleNonSuccessCallback(
        req,
        res,
        next,
        "failed"
    );
};


// Cancel callback
export const paymentCancel = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    return handleNonSuccessCallback(
        req,
        res,
        next,
        "cancelled"
    );
};


// IPN callback
export const paymentIPN = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const valId = req.body.val_id;

        if (
            typeof valId !== "string" ||
            !valId.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Validation ID is missing!",
            });
        }

        // Store gateway-originated evidence for reconciliation
        await storeGatewayCallbackEvidence(req.body?.tran_id, req.body);

        // Verify payment using the same service
        // used by the success callback.
        const payment = await processVerifiedPayment(valId);

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully!",
            data: {
                transactionId: payment.transactionId,
                status: payment.status,
            },
        });

    } catch (error) {
        // Return a non-2xx JSON response so the gateway retries
        // the IPN; never confirm payment without server-side
        // validation succeeding first.
        console.error("IPN processing failed:", error);

        return res.status(500).json({
            success: false,
            message: "Payment verification failed!",
        });
    }
};


// Customer payment history
export const getMyPayments = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user as {
            id: string;
        };

        const page = Math.max(
            1,
            Number(req.query.page) || 1
        );

        const limit = Math.min(
            50,
            Math.max(
                1,
                Number(req.query.limit) || 10
            )
        );

        const skip = (page - 1) * limit;

        const filter = {
            customer: user.id,
        };

        const [payments, total] = await Promise.all([
            Payment.find(filter)
                .select(
                    [
                        "transactionId",
                        "wasteRequest",
                        "amount",
                        "currency",
                        "status",
                        "gateway",
                        "bankTransactionId",
                        "receiptNumber",
                        "paidAt",
                        "failedAt",
                        "failureReason",
                        "createdAt",
                    ].join(" ")
                )
                .populate("wasteRequest", "requestNumber")
                .sort({
                    createdAt: -1,
                })
                .skip(skip)
                .limit(limit)
                .lean(),

            Payment.countDocuments(filter),
        ]);

        return res.status(200).json({
            success: true,
            message: "Payment history fetched successfully!",
            data: payments,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        });

    } catch (error) {
        next(error);
    }
};


// Customer payment details
export const getMyPaymentDetails = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user as {
            id: string;
        };

        const { id } = req.params;

        if (
            typeof id !== "string" ||
            !mongoose.Types.ObjectId.isValid(id)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID!",
            });
        }

        const payment = await Payment.findOne({
            _id: id,
            customer: user.id,
        })
            .select(
                [
                    "transactionId",
                    "wasteRequest",
                    "amount",
                    "currency",
                    "status",
                    "gateway",
                    "validationId",
                    "bankTransactionId",
                    "receiptNumber",
                    "paidAt",
                    "failedAt",
                    "failureReason",
                    "createdAt",
                    "updatedAt",
                ].join(" ")
            )
            .populate("wasteRequest", "requestNumber")
            .lean();

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found!",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Payment details fetched successfully!",
            data: payment,
        });

    } catch (error) {
        next(error);
    }
};
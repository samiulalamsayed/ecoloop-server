import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { randomUUID } from "crypto";

import WasteRequest from "../models/waste-request.model.js";
import Payment from "../models/payment.model.js";

export const initiatePayment = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    let payment: mongoose.Document | null = null;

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

        // Payment is allowed only after final fee calculation
        if (wasteRequest.status !== "AWAITING_PAYMENT") {
            return res.status(400).json({
                success: false,
                message: "This request is not ready for payment!",
            });
        }

        if (
            wasteRequest.paymentStatus === "PAID" ||
            await Payment.exists({
                wasteRequest: wasteRequest._id,
                status: "PAID",
            })
        ) {
            return res.status(400).json({
                success: false,
                message: "This request has already been paid!",
            });
        }

        const amount = wasteRequest.finalFee;

        if (!amount || amount <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment amount!",
            });
        }

        const storeId = process.env.SSLCOMMERZ_STORE_ID;
        const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD;

        if (!storeId || !storePassword) {
            return res.status(500).json({
                success: false,
                message: "Payment gateway credentials are missing!",
            });
        }

        const serverUrl =
            process.env.SERVER_URL || "http://localhost:5000";

        const clientUrl =
            process.env.CLIENT_URL || "http://localhost:3000";

        const transactionId = `ECO-${randomUUID()}`;

        // Create payment record
        payment = await Payment.create({
            wasteRequest: wasteRequest._id,
            customer: user.id,
            transactionId,
            amount,
            currency: "BDT",
            status: "PENDING",
            gateway: "SSLCOMMERZ",
        });

        wasteRequest.paymentStatus = "PENDING";
        await wasteRequest.save();

        const paymentData = new URLSearchParams({
            store_id: storeId,
            store_passwd: storePassword,
            total_amount: amount.toString(),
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
        });

        // Create SSLCommerz payment session
        const gatewayResponse = await fetch(
            "https://sandbox.sslcommerz.com/gwprocess/v4/api.php",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: paymentData,
            }
        );

        const gatewayData = await gatewayResponse.json();

        if (
            !gatewayResponse.ok ||
            gatewayData.status !== "SUCCESS" ||
            !gatewayData.GatewayPageURL
        ) {
            throw new Error(
                gatewayData.failedreason ||
                "Failed to create SSLCommerz payment session!"
            );
        }

        payment.set("gatewayResponse", gatewayData);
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
        if (payment) {
            payment.set("status", "FAILED");
            await payment.save();

            const paymentRequestId = payment.get("wasteRequest");

            await WasteRequest.findByIdAndUpdate(paymentRequestId, {
                paymentStatus: "FAILED",
            });
        }

        next(error);
    }
};

// Verify payment directly with SSLCommerz
const verifySSLCommerzPayment = async (valId: string) => {
    const storeId = process.env.SSLCOMMERZ_STORE_ID;
    const storePassword = process.env.SSLCOMMERZ_STORE_PASSWORD;

    if (!storeId || !storePassword) {
        throw new Error("SSLCommerz credentials are missing!");
    }

    const validationUrl = new URL(
        "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php"
    );

    validationUrl.searchParams.set("val_id", valId);
    validationUrl.searchParams.set("store_id", storeId);
    validationUrl.searchParams.set("store_passwd", storePassword);
    validationUrl.searchParams.set("format", "json");

    const response = await fetch(validationUrl.toString());

    if (!response.ok) {
        throw new Error("SSLCommerz validation request failed!");
    }

    return await response.json();
};


// Process verified payment
const processVerifiedPayment = async (valId: string) => {
    const validation = await verifySSLCommerzPayment(valId);

    if (
        !["VALID", "VALIDATED"].includes(validation.status)
    ) {
        throw new Error("Payment verification failed!");
    }

    const payment = await Payment.findOne({
        transactionId: validation.tran_id,
    });

    if (!payment) {
        throw new Error("Payment transaction not found!");
    }

    // Validate amount and currency
    if (
        Number(validation.amount).toFixed(2) !==
        Number(payment.amount).toFixed(2) ||
        validation.currency !== "BDT"
    ) {
        throw new Error("Payment amount or currency mismatch!");
    }

    // Idempotency: do not process an already paid transaction again
    if (payment.status === "PAID") {
        return payment;
    }

    if (payment.status !== "PENDING") {
        throw new Error("This payment is no longer pending!");
    }

    const wasteRequest = await WasteRequest.findById(
        payment.wasteRequest
    );

    if (!wasteRequest) {
        throw new Error("Waste request not found!");
    }

    if (
        wasteRequest.status !== "AWAITING_PAYMENT" ||
        wasteRequest.paymentStatus !== "PENDING"
    ) {
        throw new Error("Waste request is not eligible for payment!");
    }

    // Prevent multiple successful payments for one request
    const existingPaidPayment = await Payment.exists({
        wasteRequest: payment.wasteRequest,
        status: "PAID",
    });

    if (existingPaidPayment) {
        throw new Error("This request has already been paid!");
    }

    payment.status = "PAID";
    payment.validationId = validation.val_id;
    payment.bankTransactionId = validation.bank_tran_id;
    payment.set("gatewayResponse", validation);
    payment.paidAt = new Date();

    await payment.save();

    wasteRequest.paymentStatus = "PAID";
    wasteRequest.status = "PAID";

    await wasteRequest.save();

    return payment;
};


// Success Callback
export const paymentSuccess = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const valId = req.body.val_id;

        if (!valId) {
            throw new Error("Validation ID is missing!");
        }

        const payment = await processVerifiedPayment(valId);

        const clientUrl =
            process.env.CLIENT_URL || "http://localhost:3000";

        return res.redirect(
            `${clientUrl}/payment/result?status=success&transactionId=${payment.transactionId}`
        );
    } catch (error) {
        next(error);
    }
};


// Failed Callback
export const paymentFail = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const transactionId = req.body.tran_id;

        if (transactionId) {
            const payment = await Payment.findOne({
                transactionId,
            });

            if (payment && payment.status === "PENDING") {
                payment.status = "FAILED";
                await payment.save();

                await WasteRequest.findOneAndUpdate(
                    {
                        _id: payment.wasteRequest,
                        paymentStatus: "PENDING",
                    },
                    {
                        paymentStatus: "FAILED",
                    }
                );
            }
        }

        const clientUrl =
            process.env.CLIENT_URL || "http://localhost:3000";

        return res.redirect(
            `${clientUrl}/payment/result?status=failed`
        );
    } catch (error) {
        next(error);
    }
};


// Cancel Callback
export const paymentCancel = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const transactionId = req.body.tran_id;

        if (transactionId) {
            const payment = await Payment.findOne({
                transactionId,
            });

            if (payment && payment.status === "PENDING") {
                payment.status = "FAILED";
                await payment.save();

                await WasteRequest.findOneAndUpdate(
                    {
                        _id: payment.wasteRequest,
                        paymentStatus: "PENDING",
                    },
                    {
                        paymentStatus: "FAILED",
                    }
                );
            }
        }

        const clientUrl =
            process.env.CLIENT_URL || "http://localhost:3000";

        return res.redirect(
            `${clientUrl}/payment/result?status=cancelled`
        );
    } catch (error) {
        next(error);
    }
};


// IPN Callback
export const paymentIPN = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const valId = req.body.val_id;

        if (!valId) {
            return res.status(400).json({
                success: false,
                message: "Validation ID is missing!",
            });
        }

        await processVerifiedPayment(valId);

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully!",
        });
    } catch (error) {
        next(error);
    }
};

// Get logged-in customer's payment history
export const getMyPayments = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user as { id: string };

        const payments = await Payment.find({
            customer: user.id,
        })
            .populate("wasteRequest", "requestNumber")
            .sort({ createdAt: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            message: "Payment history fetched successfully!",
            data: payments,
        });
    } catch (error) {
        next(error);
    }
};

// Get single payment details
export const getMyPaymentDetails = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user as { id: string };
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
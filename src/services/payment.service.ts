import mongoose from "mongoose";
import { db } from "../config/auth.js";
import Payment from "../models/payment.model.js";
import WasteRequest from "../models/waste-request.model.js";
import { createNotifications } from "../utils/notification.js";
import {
    validatePayment,
    queryTransaction,
} from "./sslcommerz.service.js";

const notifyPaymentCompleted = async (
    customerId: string,
    requestId: string,
    requestNumber: string,
    amount: number
) => {
    try {
        const admins = await db
            .collection("user")
            .find({ role: "admin" })
            .project({ _id: 1 })
            .toArray();

        const notifications = [
            {
                userId: customerId,
                title: "Payment Completed",
                message: `Your payment of ৳${amount} for request ${requestNumber} has been completed successfully.`,
                type: "PAYMENT" as const,
                link: `/dashboard/requests/${requestId}`,
            },
            ...admins
                .filter((admin) => admin._id)
                .map((admin) => ({
                    userId: String(admin._id),
                    title: "Payment Completed",
                    message: `Payment of ৳${amount} received for request ${requestNumber}.`,
                    type: "PAYMENT" as const,
                    link: `/admin/requests/${requestId}`,
                })),
        ];

        await createNotifications(notifications);
    } catch (error) {
        console.error("Payment notification error:", error);
    }
};

type GatewayValidation = {
    status: string;
    tran_id: string;
    val_id: string;
    amount: string | number;
    currency: string;
    bank_tran_id?: string;
};

type GatewayTransaction = {
    tran_id: string;
    status: string;
    val_id?: string;
    amount?: string | number;
};

type GatewayTransactionResponse = {
    APIConnect: string;
    element?: GatewayTransaction[];
};

type PendingPayment = {
    transactionId: string;
};

export type ReconciliationResult = {
    status: "PAID" | "FAILED" | "PENDING";
    transactionId: string;
};

type ProcessedPayment = {
    status: "PAID";
    transactionId: string;
};

const amountsEqualInPaisa = (amountA: unknown, amountB: unknown): boolean => {
    const numberA = Number(amountA);
    const numberB = Number(amountB);

    return (
        Number.isFinite(numberA) &&
        Number.isFinite(numberB) &&
        Math.round(numberA * 100) === Math.round(numberB * 100)
    );
};


// Finalize a validated payment transaction (idempotent)
const finalizePaidPayment = async (
    validation: GatewayValidation
): Promise<ProcessedPayment> => {
    const gatewayAmountNumber = Number(validation.amount);

    const session = await mongoose.startSession();

    try {
        let processedPayment: ProcessedPayment | null = null;
        const notificationState: {
            shouldNotify: boolean;
            data: {
                customerId: string;
                requestId: string;
                requestNumber: string;
                amount: number;
            } | null;
        } = {
            shouldNotify: false,
            data: null,
        };

        await session.withTransaction(async () => {
            // Reset these values whenever withTransaction retries the callback.
            notificationState.shouldNotify = false;
            notificationState.data = null;

            const payment = await Payment.findOne({
                transactionId: validation.tran_id,
            }).session(session);

            if (!payment) {
                throw new Error("Payment transaction not found!");
            }

            // Idempotency: already processed payment
            if (payment.status === "PAID") {
                processedPayment = {
                    status: "PAID",
                    transactionId: payment.transactionId,
                };

                return;
            }

            // PENDING finalizes normally. FAILED may finalize only
            // here, with fresh validator evidence in hand (e.g. a
            // validated IPN arriving after reconciliation already
            // marked this PROCESSING transaction FAILED): validated
            // gateway evidence always wins, exactly once.
            if (
                payment.status !== "PENDING" &&
                payment.status !== "FAILED"
            ) {
                throw new Error(
                    "Payment is not eligible for finalization!"
                );
            }

            // Verify stored amount
            const storedAmountNumber = Number(payment.amount);

            if (
                !Number.isFinite(storedAmountNumber) ||
                storedAmountNumber <= 0
            ) {
                throw new Error("Invalid stored payment amount!");
            }

            // Compare amounts in paisa
            const gatewayAmount = Math.round(
                gatewayAmountNumber * 100
            );

            const storedAmount = Math.round(
                storedAmountNumber * 100
            );

            if (
                gatewayAmount !== storedAmount ||
                validation.currency.toUpperCase() !==
                String(payment.currency).toUpperCase()
            ) {
                throw new Error(
                    "Payment amount or currency mismatch!"
                );
            }

            // Update WasteRequest first
            const updatedRequest =
                await WasteRequest.findOneAndUpdate(
                    {
                        _id: payment.wasteRequest,
                        status: "AWAITING_PAYMENT",
                        paymentStatus: { $in: ["PENDING", "FAILED"] },
                    },
                    {
                        $set: {
                            status: "PAID",
                            paymentStatus: "PAID",
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

            if (!updatedRequest) {
                throw new Error(
                    "Waste request is not eligible for payment!"
                );
            }

            // Update Payment in the same transaction
            const updatedPayment =
                await Payment.findOneAndUpdate(
                    {
                        _id: payment._id,
                        status: payment.status,
                    },
                    {
                        $set: {
                            status: "PAID",
                            validationId: validation.val_id,
                            bankTransactionId:
                                validation.bank_tran_id,
                            gatewayResponse: validation,
                            paidAt: new Date(),
                        },
                    },
                    {
                        new: true,
                        session,
                    }
                );

            if (!updatedPayment) {
                throw new Error(
                    "Payment status could not be updated!"
                );
            }

            processedPayment = {
                status: "PAID",
                transactionId: updatedPayment.transactionId,
            };

            // Notify only when this transaction performs the first PAID transition.
            notificationState.shouldNotify = true;
            notificationState.data = {
                customerId: String(updatedPayment.customer),
                requestId: String(updatedRequest._id),
                requestNumber: String(updatedRequest.requestNumber),
                amount: Number(updatedPayment.amount),
            };
        });

        if (!processedPayment) {
            throw new Error("Payment processing failed!");
        }
        if (notificationState.shouldNotify && notificationState.data) {
            await notifyPaymentCompleted(
                notificationState.data.customerId,
                notificationState.data.requestId,
                notificationState.data.requestNumber,
                notificationState.data.amount
            );
        }
        return processedPayment;
    } finally {
        await session.endSession();
    }
};


// Store raw gateway callback/IPN body as reconciliation evidence.
// Best-effort: never block primary callback processing.
export const storeGatewayCallbackEvidence = async (
    transactionId: unknown,
    body: unknown
): Promise<void> => {
    if (
        typeof transactionId !== "string" ||
        !transactionId.trim()
    ) {
        return;
    }

    try {
        await Payment.updateOne(
            { transactionId },
            { $set: { callbackResponse: body } }
        );
    } catch (error) {
        console.error(
            "Failed to store gateway callback evidence:",
            error
        );
    }
};


// Verify and process successful payment
export const processVerifiedPayment = async (
    valId: string
): Promise<ProcessedPayment> => {
    if (typeof valId !== "string" || !valId.trim()) {
        throw new Error("Validation ID is required!");
    }

    const validation =
        (await validatePayment(valId)) as GatewayValidation;

    if (
        !validation ||
        !["VALID", "VALIDATED"].includes(
            String(validation.status).toUpperCase()
        )
    ) {
        throw new Error("Payment verification failed!");
    }

    if (
        !validation.tran_id ||
        !validation.val_id ||
        validation.val_id !== valId ||
        validation.amount === undefined ||
        validation.amount === null ||
        validation.currency?.toUpperCase() !== "BDT"
    ) {
        throw new Error("Invalid payment validation response!");
    }

    const gatewayAmountNumber = Number(validation.amount);

    if (
        !Number.isFinite(gatewayAmountNumber) ||
        gatewayAmountNumber <= 0
    ) {
        throw new Error("Invalid gateway payment amount!");
    }

    // Persist the validated gateway evidence before finalizing so
    // reconciliation can complete the PAID transition from stored
    // evidence even if finalization fails here.
    await Payment.updateOne(
        {
            transactionId: validation.tran_id,
            status: { $in: ["PENDING", "FAILED"] },
        },
        {
            $set: {
                validationId: validation.val_id,
                bankTransactionId: validation.bank_tran_id,
                gatewayResponse: validation,
            },
        }
    );

    return await finalizePaidPayment(validation);
};


// Mark payment as failed after gateway confirmation
export const markPaymentFailed = async (
    transactionId: string
): Promise<void> => {
    const session = await mongoose.startSession();

    try {
        await session.withTransaction(async () => {
            const payment = await Payment.findOne({
                transactionId,
                status: "PENDING",
            }).session(session);

            if (!payment) {
                return;
            }

            // Update request first and verify the result
            const updatedRequest =
                await WasteRequest.updateOne(
                    {
                        _id: payment.wasteRequest,
                        status: "AWAITING_PAYMENT",
                        paymentStatus: "PENDING",
                    },
                    {
                        $set: {
                            paymentStatus: "FAILED",
                        },
                    },
                    { session }
                );

            if (updatedRequest.modifiedCount !== 1) {
                throw new Error(
                    "Waste request payment status could not be updated!"
                );
            }

            // Update payment only after request update succeeds
            const updatedPayment = await Payment.updateOne(
                {
                    _id: payment._id,
                    status: "PENDING",
                },
                {
                    $set: {
                        status: "FAILED",
                        failedAt: new Date(),
                        failureReason:
                            "Payment failed at gateway",
                    },
                },
                { session }
            );

            if (updatedPayment.modifiedCount !== 1) {
                throw new Error(
                    "Payment status could not be updated!"
                );
            }
        });
    } finally {
        await session.endSession();
    }
};


// Reconcile pending payment with SSLCommerz
export const reconcilePendingPayment = async (
    payment: PendingPayment
): Promise<ReconciliationResult> => {
    const pendingResult: ReconciliationResult = {
        status: "PENDING",
        transactionId: payment.transactionId,
    };

    try {
        // Check current database status first
        const currentPayment = await Payment.findOne({
            transactionId: payment.transactionId,
        }).select(
            "status transactionId amount currency wasteRequest validationId gatewayResponse callbackResponse"
        );

        if (!currentPayment) {
            return pendingResult;
        }

        if (
            currentPayment.status === "PAID" ||
            currentPayment.status === "FAILED"
        ) {
            return {
                status: currentPayment.status,
                transactionId: currentPayment.transactionId,
            };
        }

        if (currentPayment.status !== "PENDING") {
            return pendingResult;
        }

        // Stored-evidence check first: gateway-originated success
        // evidence already received and stored in MongoDB can
        // resolve this payment without querying SSLCommerz again.
        // The Payment amount alone is never proof; every evidence
        // field is re-checked against this exact payment/request.
        const wasteRequest = await WasteRequest.findById(
            currentPayment.wasteRequest
        ).select("finalFee");

        const evidenceAmountMatches = (evidenceAmount: unknown) =>
            amountsEqualInPaisa(evidenceAmount, currentPayment.amount) &&
            !!wasteRequest &&
            amountsEqualInPaisa(evidenceAmount, wasteRequest.finalFee);

        // A) Stored validator evidence: written only after a
        // successful gateway validation, so it can finalize PAID
        // with no further gateway call.
        const storedValidation = currentPayment.gatewayResponse as
            | GatewayValidation
            | undefined;

        if (
            storedValidation &&
            typeof storedValidation === "object" &&
            ["VALID", "VALIDATED"].includes(
                String(storedValidation.status).toUpperCase()
            ) &&
            storedValidation.tran_id === payment.transactionId &&
            !!storedValidation.val_id &&
            storedValidation.val_id === currentPayment.validationId &&
            String(storedValidation.currency).toUpperCase() === "BDT" &&
            String(storedValidation.currency).toUpperCase() ===
            String(currentPayment.currency).toUpperCase() &&
            evidenceAmountMatches(storedValidation.amount)
        ) {
            const processedPayment = await finalizePaidPayment(
                storedValidation
            );

            return {
                status: processedPayment.status,
                transactionId: processedPayment.transactionId,
            };
        }

        // B) Stored callback/IPN evidence: gateway-originated body
        // received earlier via success callback or IPN. Tran,
        // amount and currency must all match this payment, then
        // val_id is re-validated server-side inside
        // processVerifiedPayment before PAID.
        const callbackEvidence = currentPayment.callbackResponse as
            | {
                tran_id?: unknown;
                val_id?: unknown;
                amount?: unknown;
                currency?: unknown;
            }
            | undefined;

        if (
            callbackEvidence &&
            typeof callbackEvidence.val_id === "string" &&
            callbackEvidence.val_id.trim() &&
            callbackEvidence.tran_id === payment.transactionId &&
            String(callbackEvidence.currency ?? "").toUpperCase() ===
            "BDT" &&
            evidenceAmountMatches(callbackEvidence.amount)
        ) {
            const processedPayment = await processVerifiedPayment(
                callbackEvidence.val_id
            );

            return {
                status: processedPayment.status,
                transactionId: processedPayment.transactionId,
            };
        }

        // Query SSLCommerz
        const result =
            (await queryTransaction(
                payment.transactionId
            )) as GatewayTransactionResponse;

        if (!result || result.APIConnect !== "DONE") {
            return pendingResult;
        }

        const transactions = Array.isArray(result.element)
            ? result.element
            : [];

        const transaction = transactions.find(
            (item) =>
                item.tran_id === payment.transactionId
        );

        if (!transaction) {
            return pendingResult;
        }

        const gatewayStatus = String(
            transaction.status || ""
        ).toUpperCase();

        // Verify successful transaction again.
        // Transaction-level evidence is required: this exact
        // tran_id (matched above) must report a validated status
        // and the exact stored amount for this payment. Amount
        // matching alone never marks PAID; on a full match the
        // val_id is still independently re-validated with the
        // gateway validator API inside processVerifiedPayment.
        if (
            ["VALID", "VALIDATED"].includes(gatewayStatus) &&
            transaction.val_id
        ) {
            const queriedAmount = Number(transaction.amount);
            const storedAmount = Number(currentPayment.amount);

            const amountMatches =
                Number.isFinite(queriedAmount) &&
                Number.isFinite(storedAmount) &&
                Math.round(queriedAmount * 100) ===
                Math.round(storedAmount * 100);

            if (!amountMatches) {
                return pendingResult;
            }

            const processedPayment =
                await processVerifiedPayment(transaction.val_id);

            return {
                status: processedPayment.status,
                transactionId: processedPayment.transactionId,
            };
        }

        // Mark failed only after gateway confirmation. This point
        // is reached only when no stored validated evidence exists
        // (checked above), so PROCESSING without evidence also
        // resolves as FAILED and the customer can retry instead of
        // waiting indefinitely. UNATTEMPTED (never attempted) and
        // EXPIRED (session validity elapsed) are likewise
        // definitive unsuccessful outcomes. A later validated IPN
        // for this transaction can still finalize PAID via
        // processVerifiedPayment; PROCESSING itself is never
        // trusted as success evidence.
        if (
            [
                "FAILED",
                "CANCELLED",
                "UNATTEMPTED",
                "EXPIRED",
                "PROCESSING",
            ].includes(gatewayStatus)
        ) {
            await markPaymentFailed(payment.transactionId);

            const latestPayment = await Payment.findOne({
                transactionId: payment.transactionId,
            }).select("status transactionId");

            return {
                status:
                    latestPayment?.status === "FAILED"
                        ? "FAILED"
                        : latestPayment?.status === "PAID"
                            ? "PAID"
                            : "PENDING",
                transactionId: payment.transactionId,
            };
        }

        // Unknown or pending gateway status
        return pendingResult;
    } catch (error) {
        console.error(
            `Payment reconciliation failed: ${payment.transactionId} `,
            error
        );

        // Never change payment status because of API/network errors
        return pendingResult;
    }
};

import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import PDFDocument from "pdfkit";
import { ObjectId, type Filter, type Document } from "mongodb";

import Payment from "../models/payment.model.js";
import WasteRequest from "../models/waste-request.model.js";

const formatDate = (date?: Date | string | null) => {
    if (!date) return "Not available";

    return new Date(date).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric",
    });
};

const money = (amount: number) =>
    `BDT ${Number(amount || 0).toLocaleString("en-BD", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;

const getUserInfo = async (userId: string) => {
    const collection = mongoose.connection.db!.collection("user");

    const user = await collection.findOne(
        { _id: userId as unknown as ObjectId },
        {
            projection: {
                name: 1,
                email: 1,
                phoneNumber: 1,
            },
        }
    );

    return user;
};

export const downloadPaymentReceipt = async (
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

        // Only the owner can download their receipt.
        const payment = await Payment.findOne({
            _id: id,
            customer: user.id,
            status: "PAID",
        }).lean();

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Paid payment not found!",
            });
        }

        const wasteRequest = await WasteRequest.findById(
            payment.wasteRequest
        ).lean();

        if (!wasteRequest) {
            return res.status(404).json({
                success: false,
                message: "Waste request not found!",
            });
        }

        const [customer, operator] = await Promise.all([
            getUserInfo(String(payment.customer)),
            wasteRequest.assignedOperator
                ? getUserInfo(String(wasteRequest.assignedOperator))
                : Promise.resolve(null),
        ]);

        const company = {
            name: process.env.COMPANY_NAME || "EcoLoop",
            tagline:
                process.env.COMPANY_TAGLINE ||
                "Smart Waste Collection & Recycling",
            address:
                process.env.COMPANY_ADDRESS || "Dhaka, Bangladesh",
            phone: process.env.COMPANY_PHONE || "Not provided",
            email:
                process.env.COMPANY_EMAIL || "Not provided",
            website:
                process.env.COMPANY_WEBSITE || "Not provided",
        };

        const receiptNumber =
            payment.receiptNumber || `RCP-${payment.transactionId}`;

        const doc = new PDFDocument({
            size: "A4",
            margins: {
                top: 45,
                bottom: 45,
                left: 45,
                right: 45,
            },
            bufferPages: true,
        });

        const filename = `EcoLoop-Receipt-${payment.transactionId}.pdf`;

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${filename}"`
        );

        doc.pipe(res);

        const pageWidth = doc.page.width;
        const left = 45;
        const right = pageWidth - 45;
        const contentWidth = right - left;

        const green = "#087A55";
        const dark = "#1F2937";
        const muted = "#64748B";
        const light = "#F1F7F4";

        // Company Header
        doc.rect(0, 0, pageWidth, 125).fill(green);

        doc
            .fillColor("#FFFFFF")
            .font("Helvetica-Bold")
            .fontSize(27)
            .text(company.name, left, 35);

        doc
            .font("Helvetica")
            .fontSize(10)
            .text(company.tagline, left, 69);

        doc
            .fontSize(9)
            .text(company.address, left, 89);

        doc
            .fontSize(9)
            .text(
                `${company.phone} | ${company.email}`,
                left,
                103
            );

        doc
            .fillColor("#FFFFFF")
            .font("Helvetica-Bold")
            .fontSize(17)
            .text("PAYMENT RECEIPT", 365, 43, {
                width: 185,
                align: "right",
            });

        doc
            .font("Helvetica")
            .fontSize(9)
            .text(
                `Receipt: ${receiptNumber}`,
                365,
                70,
                { width: 185, align: "right" }
            );

        doc
            .text(
                `Issued: ${formatDate(new Date())}`,
                365,
                85,
                { width: 185, align: "right" }
            );

        let y = 150;

        // Section heading
        const section = (title: string) => {
            doc
                .fillColor(green)
                .font("Helvetica-Bold")
                .fontSize(11)
                .text(title.toUpperCase(), left, y);

            y += 22;
        };

        const field = (
            label: string,
            value: string,
            x: number,
            fieldY: number,
            width = 240
        ) => {
            doc
                .fillColor(muted)
                .font("Helvetica")
                .fontSize(8)
                .text(label.toUpperCase(), x, fieldY);

            doc
                .fillColor(dark)
                .font("Helvetica-Bold")
                .fontSize(9)
                .text(value || "Not available", x, fieldY + 12, {
                    width,
                });
        };

        // Customer Information
        section("Customer Information");

        field(
            "Customer Name",
            customer?.name || "EcoLoop Customer",
            left,
            y
        );

        field(
            "Email Address",
            customer?.email || "Not available",
            310,
            y
        );

        y += 40;

        field(
            "Phone Number",
            customer?.phoneNumber || wasteRequest.contactPhone || "Not available",
            left,
            y
        );

        field(
            "Customer ID",
            String(payment.customer),
            310,
            y
        );

        y += 48;

        // Request Information
        section("Collection Request Information");

        field(
            "Request Number",
            wasteRequest.requestNumber,
            left,
            y
        );

        field(
            "Request Date",
            formatDate(wasteRequest.createdAt),
            310,
            y
        );

        y += 40;

        field(
            "Pickup Address",
            `${wasteRequest.pickupAddress}, ${wasteRequest.city}`,
            left,
            y,
            contentWidth
        );

        y += 35;

        field(
            "Preferred Pickup Date",
            formatDate(wasteRequest.preferredPickupDate),
            left,
            y
        );

        field(
            "Confirmed Pickup Date",
            formatDate(wasteRequest.scheduledPickupDate),
            310,
            y
        );

        y += 40;

        field(
            "Confirmed Time Slot",
            wasteRequest.scheduledTimeSlot || "Not available",
            left,
            y
        );

        field(
            "Actual Collection Date",
            formatDate(wasteRequest.collectionDate),
            310,
            y
        );

        y += 48;

        // Waste Details Table
        section("Waste Collection & Price Breakdown");

        const columns = {
            category: left,
            estimated: 240,
            actual: 315,
            price: 390,
            total: 470,
        };

        const drawTableHeader = () => {
            doc.rect(left, y, contentWidth, 25).fill(green);

            doc
                .fillColor("#FFFFFF")
                .font("Helvetica-Bold")
                .fontSize(8);

            doc.text("CATEGORY", columns.category + 7, y + 8);
            doc.text("EST. KG", columns.estimated, y + 8);
            doc.text("ACT. KG", columns.actual, y + 8);
            doc.text("PRICE/KG", columns.price, y + 8);
            doc.text("TOTAL", columns.total, y + 8);

            y += 25;
        };

        const drawTableFooterSpace = () => {
            if (y > doc.page.height - 115) {
                doc.addPage();
                y = 50;
                drawTableHeader();
            }
        };

        drawTableHeader();

        let totalActualWeight = 0;
        let calculatedTotal = 0;

        for (const [index, item] of wasteRequest.items.entries()) {
            drawTableFooterSpace();

            const actualWeight = Number(item.actualWeight || 0);
            const pricePerKg = Number(item.pricePerKg || 0);
            const lineTotal = actualWeight * pricePerKg;

            totalActualWeight += actualWeight;
            calculatedTotal += lineTotal;

            if (index % 2 === 0) {
                doc.rect(left, y, contentWidth, 27).fill(light);
            }

            doc
                .fillColor(dark)
                .font("Helvetica")
                .fontSize(8);

            doc.text(item.categoryName || "Waste", columns.category + 7, y + 9, {
                width: 115,
            });

            doc.text(
                `${Number(item.estimatedWeight || 0)} kg`,
                columns.estimated,
                y + 9
            );

            doc.text(`${actualWeight} kg`, columns.actual, y + 9);
            doc.text(money(pricePerKg), columns.price, y + 9);
            doc.text(money(lineTotal), columns.total, y + 9);

            y += 27;

            if (item.description) {
                doc
                    .fillColor(muted)
                    .fontSize(7)
                    .text(
                        `Description: ${item.description}`,
                        columns.category + 7,
                        y - 2,
                        { width: 450 }
                    );

                y += 12;
            }
        }

        y += 12;

        // Totals
        doc
            .moveTo(left, y)
            .lineTo(right, y)
            .strokeColor("#CBD5E1")
            .stroke();

        y += 14;

        field(
            "Total Actual Waste Collected",
            `${totalActualWeight.toFixed(2)} KG`,
            left,
            y
        );

        field(
            "Estimated Collection Fee",
            money(wasteRequest.estimatedFee),
            310,
            y
        );

        y += 40;

        // Collection Notes
        if (wasteRequest.collectionNotes) {
            section("Collection Notes");

            doc
                .fillColor(dark)
                .font("Helvetica")
                .fontSize(9)
                .text(wasteRequest.collectionNotes, left, y, {
                    width: contentWidth,
                });

            y = doc.y + 18;
        }

        // Operator
        field(
            "Collected By",
            operator?.name || "Assigned EcoLoop Operator",
            left,
            y
        );

        field(
            "Operator Contact",
            operator?.phoneNumber || "Not available",
            310,
            y
        );

        y += 45;

        // Payment Summary
        section("Payment Summary");

        doc.roundedRect(left, y, contentWidth, 100, 8).fill(light);

        doc
            .fillColor(muted)
            .font("Helvetica")
            .fontSize(9)
            .text("Payment Method", left + 15, y + 15);

        doc
            .fillColor(dark)
            .font("Helvetica-Bold")
            .text(payment.gateway || "SSLCOMMERZ", 190, y + 15);

        doc
            .fillColor(muted)
            .font("Helvetica")
            .text("Transaction ID", left + 15, y + 36);

        doc
            .fillColor(dark)
            .font("Helvetica-Bold")
            .fontSize(8)
            .text(payment.transactionId, 190, y + 36, {
                width: 340,
            });

        doc
            .fillColor(muted)
            .font("Helvetica")
            .fontSize(9)
            .text("Payment Date", left + 15, y + 57);

        doc
            .fillColor(dark)
            .font("Helvetica-Bold")
            .text(formatDate(payment.paidAt), 190, y + 57);

        doc
            .fillColor(muted)
            .font("Helvetica")
            .text("Payment Status", left + 15, y + 78);

        doc
            .fillColor(green)
            .font("Helvetica-Bold")
            .text("PAID - VERIFIED", 190, y + 78);

        y += 115;

        doc
            .fillColor(muted)
            .font("Helvetica")
            .fontSize(8)
            .text(
                `Bank Transaction ID: ${payment.bankTransactionId || "Not available"}`,
                left,
                y
            );

        y += 22;

        // Final Amount
        doc.roundedRect(left, y, contentWidth, 55, 8).fill(green);

        doc
            .fillColor("#FFFFFF")
            .font("Helvetica-Bold")
            .fontSize(11)
            .text("TOTAL AMOUNT PAID", left + 15, y + 20);

        doc
            .fontSize(17)
            .text(money(payment.amount), 330, y + 17, {
                width: 200,
                align: "right",
            });

        y += 75;

        // Footer
        doc
            .fillColor(green)
            .font("Helvetica-Bold")
            .fontSize(11)
            .text("Thank You for Choosing EcoLoop!", left, y, {
                width: contentWidth,
                align: "center",
            });

        doc
            .fillColor(muted)
            .font("Helvetica")
            .fontSize(8)
            .text(
                "Thank you for contributing to a cleaner and greener environment.",
                left,
                y + 19,
                {
                    width: contentWidth,
                    align: "center",
                }
            );

        doc
            .fontSize(7)
            .text(
                `${company.website} | ${company.email}`,
                left,
                y + 37,
                {
                    width: contentWidth,
                    align: "center",
                }
            );

        doc
            .fontSize(7)
            .text(
                "This is a computer-generated receipt and does not require a signature.",
                left,
                y + 51,
                {
                    width: contentWidth,
                    align: "center",
                }
            );

        // Page numbering
        const pages = doc.bufferedPageRange();

        for (
            let page = pages.start;
            page < pages.start + pages.count;
            page++
        ) {
            doc.switchToPage(page);

            doc
                .font("Helvetica")
                .fontSize(8)
                .fillColor(muted)
                .text(
                    `Page ${page + 1} of ${pages.count}`,
                    left,
                    doc.page.height - 30,
                    {
                        width: contentWidth,
                        align: "center",
                    }
                );
        }

        doc.end();

    } catch (error) {
        next(error);
    }
};
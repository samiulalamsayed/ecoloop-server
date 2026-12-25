import { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import PDFDocument from "pdfkit";

import Payment from "../models/payment.model.js";
import WasteRequest from "../models/waste-request.model.js";
import Operator from "../models/operator.model.js";
import { ObjectId } from "mongodb";

const formatDate = (date?: Date | string | null) => {
    if (!date) return "Not available";

    const parsedDate = new Date(date);
    if (Number.isNaN(parsedDate.getTime())) return "Not available";

    return parsedDate.toLocaleDateString("en-GB", {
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
    const projection = {
        projection: {
            name: 1,
            fullName: 1,
            email: 1,
            phoneNumber: 1,
        },
    };

    // Support both ObjectId-backed and string-backed Better Auth user records.
    if (ObjectId.isValid(userId)) {
        const byObjectId = await collection.findOne(
            { _id: new ObjectId(userId) },
            projection
        );
        if (byObjectId) return byObjectId;
    }

    return collection.findOne({ _id: userId } as never, projection);
};

export const downloadPaymentReceipt = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = res.locals.user as { id: string };
        const { id } = req.params;

        if (typeof id !== "string" || !mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID!",
            });
        }

        // A customer can download only their own verified, paid receipt.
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
                ? Operator.findOne({
                    userId: String(wasteRequest.assignedOperator),
                }).lean()
                : Promise.resolve(null),
        ]);

        const company = {
            name: process.env.COMPANY_NAME || "EcoLoop",
            tagline:
                process.env.COMPANY_TAGLINE ||
                "Smart Waste Collection & Recycling",
            address: process.env.COMPANY_ADDRESS || "Dhaka, Bangladesh",
            phone: process.env.COMPANY_PHONE || "Not provided",
            email: process.env.COMPANY_EMAIL || "Not provided",
            website: process.env.COMPANY_WEBSITE || "Not provided",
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
            autoFirstPage: true,
        });

        const filename = `EcoLoop-Receipt-${payment.transactionId}.pdf`;

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader(
            "Content-Disposition",
            `attachment; filename="${filename}"`
        );

        doc.pipe(res);

        const pageWidth = doc.page.width;
        const pageHeight = doc.page.height;
        const left = 45;
        const right = pageWidth - 45;
        const contentWidth = right - left;

        const green = "#087A55";
        const dark = "#1F2937";
        const muted = "#64748B";
        const light = "#F1F7F4";
        const paleGreen = "#EAF4EF";

        let y = 150;

        const drawPageHeader = () => {
            doc.rect(0, 0, pageWidth, 125).fill(green);

            doc
                .fillColor("#FFFFFF")
                .font("Helvetica-Bold")
                .fontSize(27)
                .text(company.name, left, 30, {
                    width: 250,
                    lineBreak: false,
                });

            doc
                .font("Helvetica")
                .fontSize(10)
                .text(company.tagline, left, 66, {
                    width: 250,
                    lineBreak: false,
                });

            doc
                .fontSize(9)
                .text(company.address, left, 85, {
                    width: 250,
                    lineBreak: false,
                });

            doc
                .fontSize(9)
                .text(`${company.phone} | ${company.email}`, left, 101, {
                    width: 270,
                    lineBreak: false,
                });

            // Keep the receipt metadata in its own fixed-width column.
            const metaX = 350;
            const metaWidth = right - metaX;

            doc
                .fillColor("#FFFFFF")
                .font("Helvetica-Bold")
                .fontSize(16)
                .text("PAYMENT RECEIPT", metaX, 30, {
                    width: metaWidth,
                    align: "right",
                    lineBreak: false,
                });

            doc
                .font("Helvetica")
                .fontSize(8)
                .text(`Receipt: ${receiptNumber}`, metaX, 59, {
                    width: metaWidth,
                    align: "right",
                    lineBreak: false,
                });

            doc
                .fontSize(8)
                .text(`Issued: ${formatDate(new Date())}`, metaX, 76, {
                    width: metaWidth,
                    align: "right",
                    lineBreak: false,
                });
        };

        const addPage = () => {
            doc.addPage();
            y = 50;
        };

        const ensureSpace = (requiredHeight: number) => {
            if (y + requiredHeight > pageHeight - 55) {
                addPage();
            }
        };

        const section = (title: string) => {
            ensureSpace(30);

            doc
                .fillColor(green)
                .font("Helvetica-Bold")
                .fontSize(11)
                .text(title.toUpperCase(), left, y, {
                    width: contentWidth,
                    lineBreak: false,
                });

            y += 22;
        };

        const field = (
            label: string,
            value: unknown,
            x: number,
            fieldY: number,
            width = 240
        ) => {
            const displayValue =
                value === null || value === undefined || String(value).trim() === ""
                    ? "Not available"
                    : String(value);

            doc
                .fillColor(muted)
                .font("Helvetica")
                .fontSize(8)
                .text(label.toUpperCase(), x, fieldY, {
                    width,
                    lineBreak: false,
                });

            doc
                .fillColor(dark)
                .font("Helvetica-Bold")
                .fontSize(9)
                .text(displayValue, x, fieldY + 12, {
                    width,
                    lineGap: 1,
                });
        };

        drawPageHeader();

        // Customer information
        section("Customer Information");

        field("Customer Name", customer?.name || customer?.fullName, left, y);
        field("Email Address", customer?.email, 310, y);
        y += 40;

        field(
            "Phone Number",
            customer?.phoneNumber || wasteRequest.contactPhone,
            left,
            y
        );
        field("Customer ID", String(payment.customer), 310, y);
        y += 48;

        // Collection request information
        section("Collection Request Information");

        field("Request Number", wasteRequest.requestNumber, left, y);
        field("Request Date", formatDate(wasteRequest.createdAt), 310, y);
        y += 40;

        field(
            "Pickup Address",
            [wasteRequest.pickupAddress, wasteRequest.city]
                .filter(Boolean)
                .join(", "),
            left,
            y,
            contentWidth
        );
        y += 38;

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
            wasteRequest.scheduledTimeSlot,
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

        // Waste collection and price breakdown
        section("Waste Collection & Price Breakdown");

        const columns = {
            category: left,
            estimated: 235,
            actual: 305,
            price: 380,
            total: 465,
        };

        const drawTableHeader = () => {
            doc.rect(left, y, contentWidth, 25).fill(green);

            doc
                .fillColor("#FFFFFF")
                .font("Helvetica-Bold")
                .fontSize(7.5);

            doc.text("CATEGORY", columns.category + 7, y + 8, {
                width: 145,
                lineBreak: false,
            });
            doc.text("EST. KG", columns.estimated, y + 8, {
                width: 55,
                lineBreak: false,
            });
            doc.text("ACT. KG", columns.actual, y + 8, {
                width: 55,
                lineBreak: false,
            });
            doc.text("PRICE/KG", columns.price, y + 8, {
                width: 70,
                lineBreak: false,
            });
            doc.text("TOTAL", columns.total, y + 8, {
                width: 65,
                lineBreak: false,
            });

            y += 25;
        };

        ensureSpace(45);
        drawTableHeader();

        let totalActualWeight = 0;

        const items = Array.isArray(wasteRequest.items)
            ? wasteRequest.items
            : [];

        for (const [index, item] of items.entries()) {
            const description = item.description
                ? String(item.description)
                : "";
            doc.font("Helvetica").fontSize(7);
            const descriptionHeight = description
                ? doc.heightOfString(`Description: ${description}`, {
                    width: 430,
                }) + 5
                : 0;
            const rowHeight = Math.max(27, 27 + descriptionHeight);

            if (y + rowHeight > pageHeight - 65) {
                addPage();
                drawTableHeader();
            }

            const actualWeight = Number(item.actualWeight || 0);
            const pricePerKg = Number(item.pricePerKg || 0);
            const lineTotal = actualWeight * pricePerKg;

            totalActualWeight += actualWeight;

            if (index % 2 === 0) {
                doc.rect(left, y, contentWidth, rowHeight).fill(light);
            }

            doc
                .fillColor(dark)
                .font("Helvetica")
                .fontSize(8);

            doc.text(String(item.categoryName || "Waste"), columns.category + 7, y + 9, {
                width: 145,
                lineBreak: false,
            });
            doc.text(`${Number(item.estimatedWeight || 0)} kg`, columns.estimated, y + 9, {
                width: 60,
                lineBreak: false,
            });
            doc.text(`${actualWeight} kg`, columns.actual, y + 9, {
                width: 60,
                lineBreak: false,
            });
            doc.text(money(pricePerKg), columns.price, y + 9, {
                width: 75,
                lineBreak: false,
            });
            doc.text(money(lineTotal), columns.total, y + 9, {
                width: 70,
                lineBreak: false,
            });

            if (description) {
                doc
                    .fillColor(muted)
                    .font("Helvetica")
                    .fontSize(7)
                    .text(`Description: ${description}`, columns.category + 7, y + 25, {
                        width: 430,
                    });
            }

            y += rowHeight;
        }

        ensureSpace(70);
        y += 12;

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
            money(Number(wasteRequest.estimatedFee || 0)),
            310,
            y
        );
        y += 42;

        // Collection notes
        if (wasteRequest.collectionNotes) {
            const notes = String(wasteRequest.collectionNotes);
            doc.font("Helvetica").fontSize(9);
            const notesHeight = doc.heightOfString(notes, {
                width: contentWidth,
            });

            ensureSpace(notesHeight + 45);
            section("Collection Notes");

            doc
                .fillColor(dark)
                .font("Helvetica")
                .fontSize(9)
                .text(notes, left, y, {
                    width: contentWidth,
                    lineGap: 2,
                });

            y = doc.y + 18;
        }

        // Operator information
        ensureSpace(55);
        field(
            "Collected By",
            operator?.fullName || "Assigned EcoLoop Operator",
            left,
            y
        );
        field(
            "Operator Contact",
            operator?.phoneNumber,
            310,
            y
        );
        y += 48;

        // Payment summary
        ensureSpace(165);
        section("Payment Summary");

        doc.roundedRect(left, y, contentWidth, 100, 8).fill(paleGreen);

        const paymentRows: Array<[string, string]> = [
            ["Payment Method", String(payment.gateway || "SSLCOMMERZ")],
            ["Transaction ID", String(payment.transactionId || "Not available")],
            ["Payment Date", formatDate(payment.paidAt)],
            ["Payment Status", "PAID - VERIFIED"],
        ];

        paymentRows.forEach(([label, value], index) => {
            const rowY = y + 13 + index * 22;

            doc
                .fillColor(muted)
                .font("Helvetica")
                .fontSize(8.5)
                .text(label, left + 15, rowY, {
                    width: 130,
                    lineBreak: false,
                });

            doc
                .fillColor(index === 3 ? green : dark)
                .font("Helvetica-Bold")
                .fontSize(index === 1 ? 7.5 : 8.5)
                .text(value, left + 155, rowY, {
                    width: contentWidth - 175,
                    lineBreak: false,
                });
        });

        y += 112;

        doc
            .fillColor(muted)
            .font("Helvetica")
            .fontSize(7.5)
            .text(
                `Bank Transaction ID: ${payment.bankTransactionId || "Not available"}`,
                left,
                y,
                {
                    width: contentWidth,
                    lineBreak: false,
                }
            );

        y += 24;

        // Final paid amount
        ensureSpace(80);

        doc.roundedRect(left, y, contentWidth, 55, 8).fill(green);

        doc
            .fillColor("#FFFFFF")
            .font("Helvetica-Bold")
            .fontSize(10)
            .text("TOTAL AMOUNT PAID", left + 15, y + 21, {
                width: 250,
                lineBreak: false,
            });

        doc
            .fontSize(16)
            .text(money(Number(payment.amount || 0)), 320, y + 17, {
                width: right - 335,
                align: "right",
                lineBreak: false,
            });

        y += 75;

        // Footer
        ensureSpace(75);

        doc
            .fillColor(green)
            .font("Helvetica-Bold")
            .fontSize(11)
            .text("Thank You for Choosing EcoLoop!", left, y, {
                width: contentWidth,
                align: "center",
                lineBreak: false,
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
                    lineBreak: false,
                }
            );

        doc
            .fontSize(7)
            .text(`${company.website} | ${company.email}`, left, y + 35, {
                width: contentWidth,
                align: "center",
                lineBreak: false,
            });

        doc
            .fontSize(7)
            .text(
                "This is a computer-generated receipt and does not require a signature.",
                left,
                y + 49,
                {
                    width: contentWidth,
                    align: "center",
                    lineBreak: false,
                }
            );

        // Add page numbers without triggering PDFKit's automatic page creation.
        const pages = doc.bufferedPageRange();
        const originalBottomMargin = doc.page.margins.bottom;

        for (
            let page = pages.start;
            page < pages.start + pages.count;
            page++
        ) {
            doc.switchToPage(page);
            doc.page.margins.bottom = 0;

            doc
                .font("Helvetica")
                .fontSize(8)
                .fillColor(muted)
                .text(
                    `Page ${page - pages.start + 1} of ${pages.count}`,
                    left,
                    pageHeight - 28,
                    {
                        width: contentWidth,
                        align: "center",
                        lineBreak: false,
                    }
                );

            doc.page.margins.bottom = originalBottomMargin;
        }

        doc.end();
    } catch (error) {
        next(error);
    }
};

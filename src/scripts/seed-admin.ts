import "dotenv/config";
import { auth, db } from "../config/auth.js";

const name = process.env.ADMIN_NAME?.trim();
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;

if (!name || !email || !password) {
    console.error(
        "ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required."
    );
    process.exit(1);
}

try {
    const existing = await db.collection("user").findOne({ email });

    if (existing) {
        if (existing.role !== "admin") {
            await db
                .collection("user")
                .updateOne(
                    { _id: existing._id },
                    { $set: { role: "admin" } }
                );
            console.log(`Updated existing user ${email} to admin.`);
        } else {
            console.log(`Admin already exists: ${email}`);
        }
    } else {
        const result = await auth.api.signUpEmail({
            body: { name, email, password },
            headers: new Headers(),
        });

        await db
            .collection("user")
            .updateOne({ email }, { $set: { role: "admin" } });

        console.log(
            `Admin created: ${email} (id: ${result.user.id})`
        );
    }
} catch (error) {
    console.error("Admin seed failed:", error);
    process.exitCode = 1;
} finally {
    await (db as any).client?.close().catch(() => {});
}

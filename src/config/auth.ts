import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient } from "mongodb";
import { admin as adminPlugin, jwt } from "better-auth/plugins";
import { ac, admin, operator, customer } from "./permissions.js";

const client = new MongoClient(process.env.MONGODB_ATLAS!, {
    // Serverless instances must not each open a default
    // 100-connection pool against Atlas, and server selection
    // must fail fast instead of hanging until the driver
    // topology times out.
    maxPoolSize: 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 5000,
});

// Start connecting at module load so cold-start auth operations
// queue on an already-connecting client instead of beginning
// connection setup (plus index creation) on first request.
client.connect().catch((error) => {
    console.error("Better Auth MongoDB connect failed:", error);
});

export const db = client.db();

const trustedOrigins = [
    "http://localhost:3000",
    ...(process.env.CLIENT_URL
        ? process.env.CLIENT_URL.split(",").map((url) => url.trim())
        : []),
];

export const auth = betterAuth({
    database: mongodbAdapter(db, {
        client,
    }),

    secret: process.env.BETTER_AUTH_SECRET,

    baseURL: process.env.BETTER_AUTH_URL,

    trustedOrigins,

    user: {
        additionalFields: {
            phoneNumber: {
                type: "string",
                required: false,
                input: true,
            },
        },
    },

    emailAndPassword: {
        enabled: true,
        minPasswordLength: 8,
        maxPasswordLength: 128,
    },

    databaseHooks: {
        user: {
            create: {
                before: async (user) => {
                    const phoneNumber = (
                        user as { phoneNumber?: unknown }
                    ).phoneNumber;

                    if (
                        phoneNumber !== undefined &&
                        phoneNumber !== null &&
                        phoneNumber !== "" &&
                        (typeof phoneNumber !== "string" ||
                            !/^01[3-9]\d{8}$/.test(phoneNumber.trim()))
                    ) {
                        throw new APIError("BAD_REQUEST", {
                            message:
                                "Please enter a valid Bangladeshi phone number.",
                        });
                    }
                },
            },
        },
    },

    socialProviders: {
        google: {
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        },
    },

    plugins: [
        adminPlugin({
            ac,
            roles: {
                admin,
                operator,
                customer,
            },
            defaultRole: "customer",
        }),

        jwt({
            jwt: {
                expirationTime: "1h",

                definePayload: ({ user }) => ({
                    id: user.id,
                    email: user.email,
                    role: user.role,
                }),
            },
        }),
    ],
});

import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { MongoClient } from "mongodb";
import { admin as adminPlugin, jwt } from "better-auth/plugins";
import { ac, admin, operator, customer } from "./permissions.js";

const client = new MongoClient(process.env.MONGODB_ATLAS!);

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

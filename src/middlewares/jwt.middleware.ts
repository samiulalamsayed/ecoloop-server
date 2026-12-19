import { jwtVerify, createRemoteJWKSet } from "jose";
import type { Request, Response, NextFunction } from "express";

const baseURL = process.env.BETTER_AUTH_URL!;

const JWKS = createRemoteJWKSet(
    new URL("/api/auth/jwks", baseURL)
);

const jwtMiddleware = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const authorization = req.headers.authorization;

        if (!authorization?.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication token is required!",
            });
        }

        const token = authorization.split(" ")[1];

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Authentication token is required!",
            });
        }

        const { payload } = await jwtVerify(token, JWKS, {
            issuer: baseURL,
            audience: baseURL,
        });

        const allowedRoles = ["admin", "operator", "customer"];

        if (
            typeof payload.sub !== "string" ||
            typeof payload.role !== "string" ||
            !allowedRoles.includes(payload.role)
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid authentication token!",
            });
        }

        res.locals.user = {
            id: payload.sub,
            email: payload.email,
            role: payload.role,
        };

        next();
    } catch (error) {
        console.error("JWT verification failed:", error);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired authentication token!",
        });
    }
};

export default jwtMiddleware;

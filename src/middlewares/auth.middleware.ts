import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response, NextFunction } from "express";
import { auth } from "../config/auth.js";
import jwtMiddleware from "./jwt.middleware.js";

const authMiddleware = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    // Assignment requires Bearer JWT authentication: when the
    // frontend sends Authorization: Bearer <token>, verify it as
    // JWT (same as customer/operator routes). Session-cookie auth
    // remains as fallback for server-side internal calls.
    if (req.headers.authorization?.startsWith("Bearer ")) {
        return jwtMiddleware(req, res, next);
    }

    try {
        const session = await auth.api.getSession({
            headers: fromNodeHeaders(req.headers),
        });

        if (!session) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized! Please login first.",
            });
        }

        res.locals.user = session.user;
        res.locals.session = session.session;

        next();
    } catch (error) {
        next(error);
    }
};

export default authMiddleware;
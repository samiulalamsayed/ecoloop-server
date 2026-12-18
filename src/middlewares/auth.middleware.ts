import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response, NextFunction } from "express";
import { auth } from "../config/auth.js";

const authMiddleware = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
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
import type { Request, Response, NextFunction } from "express";

const roleMiddleware = (...allowedRoles: string[]) => {
    return (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        const user = res.locals.user;

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized! Please login first.",
            });
        }

        if (!allowedRoles.includes(user.role)) {
            return res.status(403).json({
                success: false,
                message: "Forbidden! You don't have permission.",
            });
        }

        next();
    };
};

export default roleMiddleware;
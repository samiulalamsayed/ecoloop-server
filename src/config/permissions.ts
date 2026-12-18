import { createAccessControl } from "better-auth/plugins/access";
import {
    defaultStatements,
    adminAc,
} from "better-auth/plugins/admin/access";

const statement = {
    ...defaultStatements,

    wasteRequest: [
        "create",
        "readOwn",
        "cancelOwn",
        "readAssigned",
        "schedulePickup",
        "recordWeight",
        "markCollected",
        "markRecycled",
    ],

    wasteCategory: [
        "create",
        "update",
        "delete",
        "list",
    ],

    serviceArea: [
        "create",
        "update",
        "delete",
        "list",
    ],
} as const;

export const ac = createAccessControl(statement);

export const admin = ac.newRole({
    ...adminAc.statements,

    wasteRequest: [
        "create",
        "readOwn",
        "cancelOwn",
        "readAssigned",
        "schedulePickup",
        "recordWeight",
        "markCollected",
        "markRecycled",
    ],

    wasteCategory: ["create", "update", "delete", "list"],

    serviceArea: ["create", "update", "delete", "list"],
});

export const operator = ac.newRole({
    wasteRequest: [
        "readAssigned",
        "schedulePickup",
        "recordWeight",
        "markCollected",
        "markRecycled",
    ],

    wasteCategory: ["list"],
    serviceArea: ["list"],
});

export const customer = ac.newRole({
    wasteRequest: ["create", "readOwn", "cancelOwn"],
    wasteCategory: ["list"],
    serviceArea: ["list"],
});
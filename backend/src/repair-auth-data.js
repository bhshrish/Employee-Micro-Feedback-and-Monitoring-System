"use strict";
/**
 * Authentication data repair.
 *
 * Safe by default: reports inconsistencies and changes nothing.
 * `node src/repair-auth-data.js --apply` performs only idempotent repairs:
 *   - lowercase emails and backfill `emailNormalized`
 *   - reconcile organization employee seat counters
 *
 * It never deletes users, organizations, or memberships. Records that need a
 * human decision (duplicate emails, owners without a workspace, employees
 * whose workspace disappeared) are logged and left untouched.
 */
require("dotenv/config");
const mongoose = require("mongoose");
const { getConfig } = require("./config/env");

const APPLY = process.argv.includes("--apply");

async function main() {
    await mongoose.connect(getConfig().MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
    const db = mongoose.connection.db;
    const users = db.collection("users");
    const organizations = db.collection("organizations");

    const report = {
        mode: APPLY ? "apply" : "report",
        database: db.databaseName,
        users: await users.countDocuments(),
        organizations: await organizations.countDocuments(),
        normalized: 0,
        duplicates: [],
        missingOrganizations: [],
        organizationsMissingOwner: [],
        ownerWorkspaceMismatch: [],
        invalidRoles: [],
        seatCounters: [],
    };

    const allUsers = await users.find({}).project({ email: 1, emailNormalized: 1, role: 1, organizationId: 1, orgId: 1, isActive: 1 }).toArray();

    const byEmail = new Map();
    for (const user of allUsers) {
        if (typeof user.email !== "string" || !user.email.trim())
            continue;
        const normalized = user.email.trim().toLowerCase();
        byEmail.set(normalized, [...(byEmail.get(normalized) ?? []), user._id]);
    }
    for (const [email, ids] of byEmail) {
        if (ids.length > 1)
            report.duplicates.push({ email, userIds: ids.map(String) });
    }
    const duplicateEmails = new Set(report.duplicates.map((entry) => entry.email));

    const validRoles = new Set(["individual", "business", "admin"]);
    for (const user of allUsers) {
        if (!validRoles.has(user.role))
            report.invalidRoles.push({ userId: String(user._id), role: user.role });
    }

    const organizationIds = new Set((await organizations.find({}).project({ _id: 1 }).toArray()).map((org) => String(org._id)));
    for (const user of allUsers) {
        if (!user.organizationId || !organizationIds.has(String(user.organizationId))) {
            report.missingOrganizations.push({
                userId: String(user._id),
                email: user.email,
                role: user.role,
                isActive: user.isActive !== false,
                organizationId: user.organizationId ? String(user.organizationId) : null,
                legacyOrgId: user.orgId ? String(user.orgId) : null,
            });
        }
    }

    const allOrgs = await organizations.find({}).project({ name: 1, ownerId: 1, isActive: 1, employeeSeatUsage: 1 }).toArray();
    const userById = new Map(allUsers.map((user) => [String(user._id), user]));
    for (const org of allOrgs) {
        const owner = userById.get(String(org.ownerId));
        if (!owner) {
            report.organizationsMissingOwner.push({ organizationId: String(org._id), name: org.name, ownerId: String(org.ownerId) });
        }
        else if (String(owner.organizationId) !== String(org._id)) {
            report.ownerWorkspaceMismatch.push({
                organizationId: String(org._id),
                name: org.name,
                ownerEmail: owner.email,
                ownerOrganizationId: owner.organizationId ? String(owner.organizationId) : null,
            });
        }
    }

    // Idempotent writes -------------------------------------------------
    if (APPLY) {
        for (const [email, ids] of byEmail) {
            if (ids.length > 1 || duplicateEmails.has(email))
                continue;
            for (const id of ids) {
                const result = await users.updateOne(
                    { _id: id, $or: [{ email: { $ne: email } }, { emailNormalized: { $ne: email } }] },
                    { $set: { email, emailNormalized: email } },
                );
                report.normalized += result.modifiedCount;
            }
        }

        for (const org of allOrgs) {
            const activeEmployees = await users.countDocuments({
                organizationId: org._id,
                role: "individual",
                isActive: { $ne: false },
            });
            const current = org.employeeSeatUsage ?? 0;
            if (current !== activeEmployees) {
                await organizations.updateOne({ _id: org._id }, { $set: { employeeSeatUsage: activeEmployees } });
                report.seatCounters.push({ organizationId: String(org._id), from: current, to: activeEmployees });
            }
        }
    }

    console.log(JSON.stringify(report, null, 2));
    const manual = report.duplicates.length + report.missingOrganizations.length +
        report.organizationsMissingOwner.length + report.ownerWorkspaceMismatch.length + report.invalidRoles.length;
    if (manual) {
        console.log(`${manual} record group(s) need manual review. No records were deleted.`);
    }
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : "Authentication data repair failed");
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect().catch(() => { }));

"use strict";
const { Organization } = require("../models/Organization");
const { User } = require("../models/User");
const { Invitation } = require("../models/Invitation");
const { effectiveEntitlements } = require("../config/plan-entitlements");
const { getConfig } = require("../config/env");
const { AppError, forbidden, notFound } = require("../utils/errors");

/**
 * A subscription is current when it is inside its trial window or an active
 * paid subscription has not passed its paid-through date. "canceled" and
 * "trial_expired" workspaces keep read access to their own data under the
 * existing product policy, but they may not add employees.
 */
function subscriptionIsCurrent(subscription, now = new Date()) {
    if (!subscription)
        return false;
    if (subscription.status === "trialing")
        return Boolean(subscription.trialEndsAt && subscription.trialEndsAt > now);
    if (subscription.status === "active")
        return !subscription.currentPeriodEnd || subscription.currentPeriodEnd > now;
    return false;
}

async function workspaceEntitlements(organizationId, { requireCurrentSubscription = false } = {}) {
    const organization = await Organization.findById(organizationId)
        .select("name ownerId isActive employeeSeatUsage")
        .exec();
    if (!organization)
        throw notFound("Workspace not found");
    if (organization.isActive === false)
        throw forbidden("This business workspace is inactive");
    const owner = await User.findById(organization.ownerId)
        .select("isActive subscription")
        .exec();
    if (!owner || owner.isActive === false)
        throw forbidden("The workspace owner account is inactive or unavailable");
    const config = getConfig();
    if (requireCurrentSubscription && !subscriptionIsCurrent(owner.subscription)) {
        throw new AppError(402, "An active trial or subscription is required to add employees.", "SUBSCRIPTION_REQUIRED");
    }
    return {
        organization,
        owner,
        entitlements: effectiveEntitlements(owner.subscription, config),
    };
}

/**
 * Keep the atomic seat counter in sync with the actual active employee count.
 * This repairs counters written before seat accounting existed and counters
 * that missed a deactivation. It never lowers the counter, so it cannot be
 * used to bypass a concurrent reservation.
 */
async function reconcileSeatUsage(organizationId) {
    const activeEmployees = await User.countDocuments({
        organizationId,
        role: "individual",
        isActive: { $ne: false },
    });
    await Organization.updateOne(
        {
            _id: organizationId,
            $expr: {
                $lt: [{ $ifNull: ["$employeeSeatUsage", 0] }, activeEmployees],
            },
        },
        { $set: { employeeSeatUsage: activeEmployees } },
    );
    const organization = await Organization.findById(organizationId)
        .select("employeeSeatUsage")
        .lean();
    return organization?.employeeSeatUsage ?? activeEmployees;
}

async function assertInvitationCapacity(organizationId, additional = 1) {
    const { entitlements } = await workspaceEntitlements(organizationId, { requireCurrentSubscription: true });
    const limit = entitlements.employeeLimit;
    const usage = await reconcileSeatUsage(organizationId);
    if (limit === null || limit === undefined)
        return { usage, limit: null, pending: 0 };
    const pending = await Invitation.countDocuments({
        organizationId,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
    });
    if (usage + pending + additional > limit) {
        throw new AppError(409, "This workspace has reached its employee limit. Upgrade the plan or deactivate a member first.", "EMPLOYEE_LIMIT_REACHED");
    }
    return { usage, limit, pending };
}

/**
 * Atomically reserve one employee seat. The conditional update is the source
 * of truth, so two concurrent invitation acceptances cannot both take the last
 * seat.
 */
async function reserveEmployeeSeat(organizationId) {
    const { entitlements } = await workspaceEntitlements(organizationId, { requireCurrentSubscription: true });
    const limit = entitlements.employeeLimit;
    await reconcileSeatUsage(organizationId);
    const filter = {
        _id: organizationId,
        isActive: { $ne: false },
        ...(limit === null || limit === undefined
            ? {}
            : { $expr: { $lt: [{ $ifNull: ["$employeeSeatUsage", 0] }, limit] } }),
    };
    const organization = await Organization.findOneAndUpdate(
        filter,
        { $inc: { employeeSeatUsage: 1 } },
        { new: true },
    ).select("employeeSeatUsage");
    if (!organization) {
        throw new AppError(409, "This workspace has reached its employee limit. Upgrade the plan or deactivate a member first.", "EMPLOYEE_LIMIT_REACHED");
    }
    return organization.employeeSeatUsage;
}

async function releaseEmployeeSeat(organizationId) {
    await Organization.updateOne(
        { _id: organizationId, employeeSeatUsage: { $gt: 0 } },
        { $inc: { employeeSeatUsage: -1 } },
    );
}

module.exports = {
    subscriptionIsCurrent,
    workspaceEntitlements,
    reconcileSeatUsage,
    assertInvitationCapacity,
    reserveEmployeeSeat,
    releaseEmployeeSeat,
};

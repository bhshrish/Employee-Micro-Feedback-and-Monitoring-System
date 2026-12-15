"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasActiveWorkspace = hasActiveWorkspace;
const Organization_1 = require("../models/Organization");
const Team_1 = require("../models/Team");
const User_1 = require("../models/User");
const { logger } = require("../utils/logger");

/**
 * Resolve the workspace a user may access and repair a stale legacy reference.
 *
 * Safety rules:
 *  - An organization that exists but is inactive is never replaced. Suspension
 *    and deactivation must remain effective.
 *  - A missing organization is only repaired to an active organization that
 *    already names this user as owner, or to a newly created empty workspace
 *    for an active business owner. We never attach a user to an arbitrary
 *    organization or another tenant's data.
 *  - Individuals whose workspace disappeared are left for manual review: an
 *    employee must not be able to promote themselves by having a workspace
 *    silently created for them.
 */
async function hasActiveWorkspace(user) {
    if (!user || !user._id)
        return false;

    const storedUser = await User_1.User.collection.findOne(
        { _id: user._id },
        { projection: { orgId: 1, organizationId: 1, role: 1, isActive: 1, name: 1 } },
    );
    if (!storedUser)
        return false;

    const currentId = storedUser.organizationId ?? null;
    const legacyId = storedUser.orgId ?? null;

    if (currentId) {
        const current = await Organization_1.Organization.findOne({ _id: currentId })
            .select("_id isActive ownerId")
            .lean();
        if (current) {
            if (current.isActive === false) {
                // A suspended workspace stays suspended for its owner and
                // members. The only exception is a stale reference to a
                // workspace this user does not own while they own another
                // active workspace: that is legacy data, not a suspension of
                // this account.
                const ownsActiveElsewhere = String(current.ownerId) !== String(storedUser._id)
                    && await Organization_1.Organization.exists({ ownerId: storedUser._id, isActive: { $ne: false } });
                if (!ownsActiveElsewhere)
                    return false;
            }
            else {
                return true;
            }
        }
        // The reference is dangling. Fall through to legacy/owned recovery.
    }

    if (legacyId && String(legacyId) !== String(currentId)) {
        const legacy = await Organization_1.Organization.findOne({ _id: legacyId })
            .select("_id isActive ownerId")
            .lean();
        if (legacy) {
            if (legacy.isActive === false)
                return false;
            return repairWorkspaceReference(user, storedUser, legacy._id);
        }
    }

    const ownedOrganization = await Organization_1.Organization.findOne({
        ownerId: user._id,
        isActive: { $ne: false },
        ...(currentId ? { _id: { $ne: currentId } } : {}),
        ...(legacyId ? { _id: { $ne: legacyId } } : {}),
    })
        .select("_id")
        .lean();
    if (ownedOrganization) {
        return repairWorkspaceReference(user, storedUser, ownedOrganization._id);
    }

    // No organization document exists for this account. A business owner can
    // safely receive a fresh, empty workspace. An employee cannot: creating a
    // workspace would turn them into an owner and hide the real data problem.
    if (storedUser.role === "business" && storedUser.isActive !== false) {
        return provisionWorkspaceForOwner(user, storedUser);
    }

    logger.error(
        { userId: String(user._id), role: storedUser.role },
        "User workspace is missing and cannot be repaired automatically",
    );
    return false;
}

async function repairWorkspaceReference(user, storedUser, organizationId) {
    const filter = { _id: user._id };
    if (storedUser.organizationId === undefined) {
        filter.organizationId = { $exists: false };
    } else {
        filter.organizationId = storedUser.organizationId;
    }
    if (storedUser.orgId === undefined) {
        filter.orgId = { $exists: false };
    } else {
        filter.orgId = storedUser.orgId;
    }
    const repaired = await User_1.User.collection.updateOne(filter, { $set: { organizationId } });
    if (repaired.matchedCount) {
        logger.warn(
            { userId: String(user._id), organizationId: String(organizationId) },
            "Repaired a stale workspace reference",
        );
        user.organizationId = organizationId;
        return true;
    }
    // A concurrent request repaired it first. Accept only a link that now
    // points at a real, active organization.
    const latest = await User_1.User.collection.findOne(
        { _id: user._id },
        { projection: { organizationId: 1 } },
    );
    if (!latest?.organizationId)
        return false;
    const active = await Organization_1.Organization.exists({
        _id: latest.organizationId,
        isActive: { $ne: false },
    });
    if (!active)
        return false;
    user.organizationId = latest.organizationId;
    return true;
}

async function provisionWorkspaceForOwner(user, storedUser) {
    const ownerId = user._id;
    let organization;
    let team;
    try {
        organization = await Organization_1.Organization.create({
            name: `${(storedUser.name || user.name || "CalmWork").trim()}'s workspace`,
            ownerId,
            isActive: true,
            employeeSeatUsage: 0,
        });
        team = await Team_1.Team.create({ organizationId: organization._id, name: "General" });
    }
    catch (error) {
        if (organization)
            await Organization_1.Organization.deleteOne({ _id: organization._id }).catch(() => {});
        logger.error({ err: error, userId: String(user._id) }, "Could not provision a recovery workspace");
        return false;
    }

    const filter = { _id: user._id };
    if (storedUser.organizationId === undefined) {
        filter.organizationId = { $exists: false };
    } else {
        filter.organizationId = storedUser.organizationId;
    }
    const linked = await User_1.User.collection.updateOne(filter, {
        $set: { organizationId: organization._id, teamId: team._id },
    });
    if (!linked.matchedCount) {
        // Another request repaired or provisioned first. Roll back the extra
        // workspace so the database does not accumulate orphaned tenants.
        await Team_1.Team.deleteOne({ _id: team._id }).catch(() => {});
        await Organization_1.Organization.deleteOne({ _id: organization._id }).catch(() => {});
        const latest = await User_1.User.collection.findOne(
            { _id: user._id },
            { projection: { organizationId: 1 } },
        );
        if (!latest?.organizationId)
            return false;
        const active = await Organization_1.Organization.exists({
            _id: latest.organizationId,
            isActive: { $ne: false },
        });
        if (!active)
            return false;
        user.organizationId = latest.organizationId;
        return true;
    }

    logger.warn(
        { userId: String(user._id), organizationId: String(organization._id) },
        "Provisioned a replacement workspace for an orphaned business account",
    );
    user.organizationId = organization._id;
    user.teamId = team._id;
    return true;
}

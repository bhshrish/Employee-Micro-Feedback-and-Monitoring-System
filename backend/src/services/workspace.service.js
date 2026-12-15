"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listTeams = listTeams;
exports.createTeam = createTeam;
exports.archiveTeam = archiveTeam;
exports.createInvitation = createInvitation;
exports.createInvitationBatch = createInvitationBatch;
exports.listMembers = listMembers;
exports.updateMember = updateMember;
exports.ensureTeamAccess = ensureTeamAccess;
const mongoose_1 = require("mongoose");
const Team_1 = require("../models/Team");
const User_1 = require("../models/User");
const Invitation_1 = require("../models/Invitation");
const RefreshToken_1 = require("../models/RefreshToken");
const OtpChallenge_1 = require("../models/OtpChallenge");
const Organization_1 = require("../models/Organization");
const node_crypto_1 = require("node:crypto");
const env_1 = require("../config/env");
const errors_1 = require("../utils/errors");
const otpService = require("./otp.service");
const seat = require("./seat.service");
const { sendTeamInviteEmail } = require("./email.service");
const MAX_TEAM_INVITES = 5;
const INVITATION_TTL_MS = 7 * 86_400_000;
async function listTeams(organizationId) {
    return Team_1.Team.find({ organizationId, archivedAt: null }).sort({ name: 1 }).lean();
}
async function createTeam(organizationId, name) {
    return Team_1.Team.create({ organizationId, name });
}
async function archiveTeam(organizationId, teamId) {
    if (!mongoose_1.Types.ObjectId.isValid(teamId))
        throw (0, errors_1.notFound)("Team not found");
    if (!await Team_1.Team.exists({ _id: teamId, organizationId, archivedAt: null }))
        throw (0, errors_1.notFound)("Team not found");
    if (await User_1.User.exists({ organizationId, teamId }))
        throw (0, errors_1.badRequest)("Reassign team members before archiving this team");
    const team = await Team_1.Team.findOneAndUpdate({ _id: teamId, organizationId, archivedAt: null }, { $set: { archivedAt: new Date() } }, { new: true });
    if (!team)
        throw (0, errors_1.notFound)("Team not found");
    return team;
}
async function createInvitation(organizationId, inviterId, email, teamId) {
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail === env_1.getConfig().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.badRequest)("This email is reserved for the platform administrator");
    if (!mongoose_1.Types.ObjectId.isValid(teamId))
        throw (0, errors_1.notFound)("Team not found");
    const team = await Team_1.Team.findOne({ _id: teamId, organizationId, archivedAt: null });
    if (!team)
        throw (0, errors_1.notFound)("Team not found");
    if (await User_1.User.exists({ email: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }))
        throw (0, errors_1.badRequest)("An account with this email already exists");
    await seat.assertInvitationCapacity(organizationId, 1);
    const rawToken = (0, node_crypto_1.randomBytes)(32).toString("base64url");
    const tokenHash = (0, node_crypto_1.createHmac)("sha256", (0, env_1.getConfig)().JWT_REFRESH_SECRET).update(rawToken).digest("hex");
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    await Invitation_1.Invitation.updateMany({ organizationId, email: normalizedEmail, acceptedAt: null, revokedAt: null }, { $set: { acceptedAt: new Date() } });
    await Invitation_1.Invitation.create({ organizationId, teamId, inviterId, email: normalizedEmail, tokenHash, expiresAt });
    return { email: normalizedEmail, teamId: teamId.toString(), expiresAt, token: rawToken };
}
async function createInvitationBatch(organizationId, inviterId, emails, teamId) {
    const normalizedEmails = emails.map((email) => email.trim().toLowerCase());
    if (new Set(normalizedEmails).size !== normalizedEmails.length)
        throw (0, errors_1.badRequest)("Each email address can only appear once");
    if (normalizedEmails.length < 1 || normalizedEmails.length > MAX_TEAM_INVITES)
        throw (0, errors_1.badRequest)(`Invite between 1 and ${MAX_TEAM_INVITES} employees at a time`);
    if (!mongoose_1.Types.ObjectId.isValid(teamId))
        throw (0, errors_1.notFound)("Team not found");
    const team = await Team_1.Team.findOne({ _id: teamId, organizationId, archivedAt: null }).lean();
    if (!team)
        throw (0, errors_1.notFound)("Team not found");
    const organization = await Organization_1.Organization.findById(organizationId).select("name").lean();
    if (!organization)
        throw (0, errors_1.notFound)("Workspace not found");
    const reservedEmail = env_1.getConfig().OPS_ADMIN_EMAIL.toLowerCase();
    if (normalizedEmails.includes(reservedEmail))
        throw (0, errors_1.badRequest)("The platform administrator email cannot be invited");
    const existingUsers = await User_1.User.find({
        $or: normalizedEmails.map((email) => ({ email: otpService.emailPattern(email) })),
    }).select("email").lean();
    if (existingUsers.length) {
        const existingEmail = existingUsers[0].email;
        throw (0, errors_1.badRequest)(`An account with ${existingEmail} already exists`);
    }

    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
    await seat.assertInvitationCapacity(organizationId, normalizedEmails.length);
    const sent = [];
    const failed = [];
    for (const email of normalizedEmails) {
        const rawToken = (0, node_crypto_1.randomBytes)(32).toString("base64url");
        const tokenHash = (0, node_crypto_1.createHmac)("sha256", (0, env_1.getConfig)().JWT_REFRESH_SECRET).update(rawToken).digest("hex");
        const code = String((0, node_crypto_1.randomInt)(100000, 1000000));
        const invitation = await Invitation_1.Invitation.create({
            organizationId,
            teamId,
            inviterId,
            email,
            tokenHash,
            expiresAt,
        });
        const challengeFilter = { channel: "email", destination: email, purpose: "team-invite" };
        const previousChallenge = await OtpChallenge_1.OtpChallenge.findOne(challengeFilter).select("+codeHash").lean();
        const challenge = await OtpChallenge_1.OtpChallenge.findOneAndUpdate(challengeFilter, {
            $set: {
                ...challengeFilter,
                codeHash: otpService.hashCode(email, "team-invite", code),
                payload: { invitationId: invitation._id.toString() },
                attempts: 0,
                resendAfter: expiresAt,
                expiresAt,
                consumedAt: null,
            },
        }, { upsert: true, new: true, runValidators: true });
        try {
            await sendTeamInviteEmail({
                to: email,
                code,
                organizationName: organization.name,
                teamName: team.name,
                expiresInDays: 7,
            });
            await Invitation_1.Invitation.updateMany({
                organizationId,
                email,
                acceptedAt: null,
                _id: { $ne: invitation._id },
            }, { $set: { acceptedAt: new Date() } });
            sent.push(email);
        }
        catch (error) {
            await Invitation_1.Invitation.deleteOne({ _id: invitation._id, acceptedAt: null });
            if (previousChallenge) {
                await OtpChallenge_1.OtpChallenge.updateOne({ _id: challenge._id }, {
                    $set: {
                        codeHash: previousChallenge.codeHash,
                        payload: previousChallenge.payload,
                        attempts: previousChallenge.attempts,
                        resendAfter: previousChallenge.resendAfter,
                        expiresAt: previousChallenge.expiresAt,
                        consumedAt: previousChallenge.consumedAt,
                    },
                });
            }
            else {
                await OtpChallenge_1.OtpChallenge.deleteOne({
                    _id: challenge._id,
                    "payload.invitationId": invitation._id.toString(),
                });
            }
            failed.push({
                email,
                message: error instanceof Error ? error.message : "Email delivery failed.",
            });
        }
    }
    return { sent, failed };
}
async function listMembers(organizationId, teamId) {
    const users = await User_1.User.find({ organizationId, ...(teamId ? { teamId } : {}) }).select("name email role teamId createdAt").populate("teamId", "name").sort({ name: 1 }).lean();
    return users;
}
async function updateMember(organizationId, actorId, memberId, input) {
    if (!mongoose_1.Types.ObjectId.isValid(memberId))
        throw (0, errors_1.notFound)("Member not found");
    if (actorId.toString() === memberId && input.role)
        throw (0, errors_1.badRequest)("You cannot change your own role");
    const member = await User_1.User.findOne({ _id: memberId, organizationId }).select("role");
    if (!member)
        throw (0, errors_1.notFound)("Member not found");
    if (member.role === "business" && input.role === "individual") {
        const remainingBusinessAccounts = await User_1.User.countDocuments({
            organizationId,
            role: "business",
            isActive: { $ne: false },
            _id: { $ne: member._id },
        });
        if (remainingBusinessAccounts === 0)
            throw (0, errors_1.badRequest)("At least one active Business account is required");
    }
    const update = {};
    let seatDelta = 0;
    if (input.role) {
        update.role = input.role;
        if (member.role === "individual" && input.role === "business")
            seatDelta = -1;
        if (member.role === "business" && input.role === "individual")
            seatDelta = 1;
    }
    if (input.teamId !== undefined) {
        if (input.teamId !== null) {
            if (!mongoose_1.Types.ObjectId.isValid(input.teamId) || !await Team_1.Team.exists({ _id: input.teamId, organizationId, archivedAt: null })) {
                throw (0, errors_1.badRequest)("Team does not belong to this workspace");
            }
        }
        update.teamId = input.teamId;
    }
    // A demotion to employee consumes a seat; a promotion releases one.
    if (seatDelta > 0)
        await seat.reserveEmployeeSeat(organizationId);
    let user;
    try {
        user = await User_1.User.findOneAndUpdate({ _id: memberId, organizationId }, { $set: update }, { new: true })
            .select("name email role teamId organizationId");
    }
    catch (error) {
        if (seatDelta > 0)
            await seat.releaseEmployeeSeat(organizationId);
        throw error;
    }
    if (!user)
        throw (0, errors_1.notFound)("Member not found");
    if (seatDelta < 0)
        await seat.releaseEmployeeSeat(organizationId);
    if (input.role && input.role !== member.role) {
        // Role changes alter authorization immediately, so existing refresh
        // sessions for that member are revoked.
        await RefreshToken_1.RefreshToken.updateMany({ userId: member._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    }
    return user;
}
async function ensureTeamAccess(organizationId, teamId, actorTeamId, canViewAll) {
    if (!mongoose_1.Types.ObjectId.isValid(teamId))
        throw (0, errors_1.notFound)("Team not found");
    const team = await Team_1.Team.findOne({ _id: teamId, organizationId, archivedAt: null }).lean();
    if (!team)
        throw (0, errors_1.notFound)("Team not found");
    if (!canViewAll && actorTeamId?.toString() !== teamId)
        throw (0, errors_1.forbidden)("You can only view your assigned team");
    return team;
}

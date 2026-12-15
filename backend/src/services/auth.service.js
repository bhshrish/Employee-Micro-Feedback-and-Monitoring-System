"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashRefreshToken = hashRefreshToken;
exports.accessToken = accessToken;
exports.createRefreshToken = createRefreshToken;
exports.createSessionForUser = createSessionForUser;
exports.publicUser = publicUser;
exports.createOwnerAccount = createOwnerAccount;
exports.signup = signup;
exports.signupSession = signupSession;
exports.signin = signin;
exports.signinWithOAuth = signinWithOAuth;
exports.createInvitedUser = createInvitedUser;
exports.acceptInvitation = acceptInvitation;
exports.acceptInvitationSession = acceptInvitationSession;
exports.acceptInvitationByIdSession = acceptInvitationByIdSession;
exports.rotateRefreshToken = rotateRefreshToken;
exports.revokeRefreshToken = revokeRefreshToken;
exports.revokeAllRefreshTokens = revokeAllRefreshTokens;
exports.getCurrentUser = getCurrentUser;
exports.escapeEmailForRegex = escapeEmailForRegex;
exports.updateProfile = updateProfile;
exports.requestEmailChange = requestEmailChange;
exports.verifyEmailChange = verifyEmailChange;
exports.hashResetToken = hashResetToken;
exports.createPasswordResetToken = createPasswordResetToken;
exports.forgotPassword = forgotPassword;
exports.resetPassword = resetPassword;
exports.changePassword = changePassword;
exports.normalizeEmail = normalizeEmail;
const node_crypto_1 = require("node:crypto");
const bcryptjs_1 = require("bcryptjs");
const jsonwebtoken_1 = require("jsonwebtoken");
const mongoose_1 = require("mongoose");
const env_1 = require("../config/env");
const Organization_1 = require("../models/Organization");
const Invitation_1 = require("../models/Invitation");
const RefreshToken_1 = require("../models/RefreshToken");
const PasswordResetToken_1 = require("../models/PasswordResetToken");
const EmailChangeToken_1 = require("../models/EmailChangeToken");
const OperationsAdmin_1 = require("../models/OperationsAdmin");
const Team_1 = require("../models/Team");
const User_1 = require("../models/User");
const OAuthIdentity_1 = require("../models/OAuthIdentity");
const email_1 = require("./email.service");
const seat = require("./seat.service");
const operationsAuth = require("./operations-auth.service");
const errors_1 = require("../utils/errors");
const logger_1 = require("../utils/logger");
const { hasActiveWorkspace } = require("../utils/active-workspace");
const BCRYPT_ROUNDS = 12;
function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}
function emailMatch(normalizedEmail) {
    return {
        $or: [
            { emailNormalized: normalizedEmail },
            { email: new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i") },
        ],
    };
}
function userEmailFilter(normalizedEmail, extra = {}) {
    return { $and: [emailMatch(normalizedEmail), extra] };
}
function hashRefreshToken(token) {
    return (0, node_crypto_1.createHmac)("sha256", (0, env_1.getConfig)().JWT_REFRESH_SECRET).update(token).digest("hex");
}
function accessToken(user) {
    return jsonwebtoken_1.sign({ typ: "access", org: user.organizationId.toString(), role: user.role }, (0, env_1.getConfig)().JWT_ACCESS_SECRET, {
        subject: user._id.toString(),
        expiresIn: (0, env_1.getConfig)().ACCESS_TOKEN_TTL,
        issuer: "calmwork-api",
        audience: "calmwork-client",
    });
}
async function createRefreshToken(userId, familyId = (0, node_crypto_1.randomUUID)()) {
    const raw = (0, node_crypto_1.randomBytes)(48).toString("base64url");
    await RefreshToken_1.RefreshToken.create({
        userId,
        tokenHash: hashRefreshToken(raw),
        familyId,
        expiresAt: new Date(Date.now() + (0, env_1.getConfig)().REFRESH_TOKEN_DAYS * 86_400_000),
    });
    return { raw, familyId };
}
async function createSessionForUser(user) {
    if (user.subscription.status === "trialing" && user.subscription.trialEndsAt <= new Date()) {
        user.subscription.status = "trial_expired";
        await user.save();
    }
    const refresh = await createRefreshToken(user._id);
    return { user: publicUser(user), accessToken: accessToken(user), refreshToken: refresh.raw };
}
function publicUser(user) {
    const subscription = user.subscription;
    const trialExpired = subscription.status === "trialing" && subscription.trialEndsAt <= new Date();
    const providers = Array.isArray(user.authProviders) ? user.authProviders : [];
    const hasPassword = Boolean(user.passwordHash) || providers.includes("password");
    return {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone ?? null,
        organizationId: user.organizationId.toString(),
        teamId: user.teamId?.toString() ?? null,
        role: user.role,
        emailVerified: Boolean(user.emailVerified),
        hasPassword,
        authProviders: providers.length ? providers : hasPassword ? ["password"] : [],
        subscription: {
            plan: subscription.plan,
            status: trialExpired ? "trial_expired" : subscription.status,
            trialEndsAt: subscription.trialEndsAt,
            currentPeriodEnd: subscription.currentPeriodEnd,
            trialDaysLeft: trialExpired ? 0 : subscription.status === "trialing"
                ? Math.max(0, Math.ceil((subscription.trialEndsAt.getTime() - Date.now()) / 86_400_000))
                : 0,
        },
        settings: user.settings,
    };
}
async function createOwnerAccount(input) {
    const accountType = input.accountType === "business" ? "business" : "individual";
    const normalizedEmail = normalizeEmail(input.email);
    if (!normalizedEmail)
        throw (0, errors_1.badRequest)("A valid email address is required", "INVALID_EMAIL");
    if (normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    if (await User_1.User.exists(emailMatch(normalizedEmail)))
        throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
    const ownerId = new mongoose_1.Types.ObjectId();
    const organization = await Organization_1.Organization.create({
        name: accountType === "business" && input.organizationName?.trim()
            ? input.organizationName.trim()
            : `${input.name.trim()}'s workspace`,
        ...(accountType === "business" ? {
            organizationSize: input.organizationSize,
            industry: input.industry?.trim(),
        } : {}),
        ownerId,
        employeeSeatUsage: 0,
    });
    const team = await Team_1.Team.create({ organizationId: organization._id, name: "General" });
    let user;
    try {
        user = await User_1.User.create({
            _id: ownerId,
            organizationId: organization._id,
            teamId: team._id,
            name: input.name.trim(),
            email: normalizedEmail,
            emailNormalized: normalizedEmail,
            ...(input.password ? { passwordHash: await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS) } : {}),
            emailVerified: Boolean(input.emailVerified),
            authProviders: [input.authProvider === "google" ? "google" : "password"],
            role: accountType,
            subscription: { plan: "Team", status: "trialing", trialEndsAt: new Date(Date.now() + 14 * 86_400_000) },
        });
    }
    catch (error) {
        await Team_1.Team.deleteOne({ _id: team._id });
        await Organization_1.Organization.deleteOne({ _id: organization._id });
        if (error && typeof error === "object" && "code" in error && error.code === 11000)
            throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
        throw error;
    }
    return user;
}
async function signup(input) {
    return publicUser(await createOwnerAccount(input));
}
async function signupSession(input) {
    return createSessionForUser(await createOwnerAccount(input));
}
async function signin(input) {
    const normalizedEmail = normalizeEmail(input.email);
    if (!normalizedEmail || normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.unauthorized)("Email or password is incorrect");
    const user = await User_1.User.findOne(userEmailFilter(normalizedEmail)).select("+passwordHash");
    // Google-only accounts deliberately have no password hash. Comparing
    // against a dummy hash keeps the response time similar for missing users.
    const passwordMatches = user?.passwordHash
        ? await bcryptjs_1.compare(input.password, user.passwordHash)
        : await bcryptjs_1.compare(input.password, "$2a$12$dyzri0DiGXnLYFSlvh/ZWuWmPLxkm/Rkzea1WdZ6fmJfC3kzVNIo2");
    if (!user || !user.isActive || !passwordMatches) {
        logger_1.logger.warn("Password sign-in failed");
        throw (0, errors_1.unauthorized)("Email or password is incorrect");
    }
    if (input.accountType && user.role !== input.accountType)
        throw (0, errors_1.unauthorized)("Email or password is incorrect");
    if (!await hasActiveWorkspace(user))
        throw (0, errors_1.unauthorized)("This workspace is inactive");
    if (user.emailNormalized !== normalizedEmail) {
        // Opportunistic backfill for legacy rows. The repair script performs
        // this in bulk; this keeps an individual account usable meanwhile.
        await User_1.User.updateOne({ _id: user._id }, { $set: { emailNormalized: normalizedEmail } });
    }
    logger_1.logger.info({ userId: user._id.toString(), role: user.role }, "Password sign-in succeeded");
    return createSessionForUser(user);
}
async function acceptInvitationForOAuth({ email, providerName }) {
    const now = new Date();
    const invitation = await Invitation_1.Invitation.findOne({
        email: new RegExp(`^${escapeEmailForRegex(email)}$`, "i"),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
    }).sort({ createdAt: -1 });
    if (!invitation)
        return null;
    const accountName = typeof providerName === "string" ? providerName.trim() : "";
    const name = accountName.length >= 2 ? accountName.slice(0, 100) : email.slice(0, 100);
    return acceptInvitationRecord(invitation, { name, email }, { oauth: true });
}
async function signinWithOAuth({ provider, subject, email, emailVerified, name: providerName, accountType = "individual" }) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail || !emailVerified)
        throw new errors_1.AppError(401, "Google must provide a verified email address.", "OAUTH_EMAIL_UNVERIFIED");
    if (typeof subject !== "string" || !subject)
        throw new errors_1.AppError(401, "The sign-in token is invalid.", "OAUTH_INVALID_TOKEN");
    const requestedType = accountType === "business" ? "business" : "individual";

    let identity = await OAuthIdentity_1.OAuthIdentity.findOne({ provider, subject });
    let user = identity ? await User_1.User.findById(identity.userId).select("+passwordHash") : null;
    if (identity && !user)
        throw new errors_1.AppError(401, "The linked employee account is unavailable.", "OAUTH_IDENTITY_UNAVAILABLE");

    if (!user) {
        // The identity is new. Link only by the provider-verified email: the
        // caller has already validated Google's signature, issuer, audience,
        // expiry, nonce, and email_verified claim.
        user = await User_1.User.findOne(userEmailFilter(normalizedEmail)).select("+passwordHash");
        if (!user && requestedType === "business") {
            const accountName = typeof providerName === "string" ? providerName.trim() : "";
            try {
                user = await createOwnerAccount({
                    name: accountName.length >= 2 ? accountName.slice(0, 100) : normalizedEmail.slice(0, 100),
                    email: normalizedEmail,
                    accountType: "business",
                    authProvider: "google",
                    emailVerified: true,
                });
            }
            catch (error) {
                if (error?.code !== "EMAIL_IN_USE")
                    throw error;
                user = await User_1.User.findOne(userEmailFilter(normalizedEmail)).select("+passwordHash");
            }
        }
        if (!user && requestedType === "individual") {
            user = await acceptInvitationForOAuth({ email: normalizedEmail, providerName });
        }
        if (!user)
            throw new errors_1.AppError(404, "No employee account or pending invitation was found for this Google email.", "OAUTH_NO_ACCOUNT");
    }

    if (!user.isActive)
        throw new errors_1.AppError(403, user.role === "business" ? "This business account is inactive." : "This employee account is inactive.", "OAUTH_ACCOUNT_INACTIVE");
    if (requestedType === "business" && user.role !== "business")
        throw new errors_1.AppError(403, "Google sign-in is available only for business accounts.", "OAUTH_BUSINESS_ONLY");
    if (requestedType === "individual" && user.role !== "individual")
        throw new errors_1.AppError(403, "Google sign-in is available only for employee accounts.", "OAUTH_EMPLOYEE_ONLY");
    if (!await hasActiveWorkspace(user))
        throw new errors_1.AppError(403, user.role === "business" ? "This business workspace is inactive or unavailable." : "This employee workspace is inactive.", "OAUTH_WORKSPACE_INACTIVE");

    if (!identity) {
        // Never silently replace a different Google identity already linked to
        // this account: that would let a second Google account take it over.
        const existingLink = await OAuthIdentity_1.OAuthIdentity.findOne({ provider, userId: user._id }).select("subject");
        if (existingLink && existingLink.subject !== subject) {
            throw new errors_1.AppError(409, "This account is already linked to a different Google account.", "OAUTH_IDENTITY_CONFLICT");
        }
        try {
            identity = await OAuthIdentity_1.OAuthIdentity.create({
                provider,
                subject,
                userId: user._id,
                email: normalizedEmail,
            });
        }
        catch (error) {
            if (error?.code !== 11000)
                throw error;
            identity = await OAuthIdentity_1.OAuthIdentity.findOne({ provider, subject });
            if (!identity || identity.userId.toString() !== user._id.toString())
                throw new errors_1.AppError(409, "This Google account is already linked to another employee.", "OAUTH_IDENTITY_CONFLICT");
        }
        await User_1.User.updateOne(
            { _id: user._id },
            { $set: { emailVerified: true }, $addToSet: { authProviders: "google" } },
        );
        user.emailVerified = true;
        if (!Array.isArray(user.authProviders))
            user.authProviders = [];
        if (!user.authProviders.includes("google"))
            user.authProviders.push("google");
        logger_1.logger.info({ userId: user._id.toString(), provider }, "OAuth identity linked to an existing account");
    }
    return createSessionForUser(user);
}
async function createInvitedUser(input) {
    const normalizedEmail = normalizeEmail(input.email);
    if (normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const now = new Date();
    const invitation = await Invitation_1.Invitation.findOne({
        tokenHash: hashRefreshToken(input.token),
        email: new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i"),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
    });
    if (!invitation)
        throw (0, errors_1.unauthorized)("Invitation is invalid or expired");
    return acceptInvitationRecord(invitation, input);
}
async function acceptInvitationRecord(invitation, input, { oauth = false } = {}) {
    const normalizedEmail = normalizeEmail(input.email);
    if (!normalizedEmail || normalizedEmail !== normalizeEmail(invitation.email))
        throw (0, errors_1.unauthorized)("Invitation is invalid or expired");
    if (normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const now = new Date();

    const organization = await Organization_1.Organization.findById(invitation.organizationId).select("ownerId isActive");
    if (!organization || organization.isActive === false) {
        if (oauth)
            throw new errors_1.AppError(403, "This workspace is inactive or unavailable.", "OAUTH_WORKSPACE_INACTIVE");
        throw (0, errors_1.unauthorized)("This workspace is inactive");
    }
    const owner = await User_1.User.findById(organization.ownerId).select("+passwordHash");
    if (!owner || owner.isActive === false) {
        if (oauth)
            throw new errors_1.AppError(403, "The invited employee workspace is unavailable.", "OAUTH_WORKSPACE_INACTIVE");
        throw (0, errors_1.unauthorized)("Workspace owner account is unavailable");
    }
    const team = await Team_1.Team.exists({ _id: invitation.teamId, organizationId: organization._id, archivedAt: null });
    if (!team) {
        if (oauth)
            throw new errors_1.AppError(403, "The invited team is unavailable.", "OAUTH_WORKSPACE_INACTIVE");
        throw (0, errors_1.unauthorized)("Invitation team is unavailable");
    }
    if (await User_1.User.exists(userEmailFilter(normalizedEmail))) {
        if (oauth)
            throw new errors_1.AppError(409, "An account with this email already exists.", "EMAIL_IN_USE");
        throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
    }

    // Reserve the seat before consuming the invitation so the atomic counter,
    // not a read-then-write count, decides whether the workspace is full.
    await seat.reserveEmployeeSeat(organization._id);
    const consumed = await Invitation_1.Invitation.findOneAndUpdate({
        _id: invitation._id,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
    }, { $set: { acceptedAt: now } }, { new: false });
    if (!consumed) {
        await seat.releaseEmployeeSeat(organization._id);
        throw (0, errors_1.unauthorized)("Invitation is invalid or expired");
    }
    try {
        const user = await User_1.User.create({
            organizationId: organization._id,
            teamId: invitation.teamId,
            name: input.name.trim(),
            email: normalizedEmail,
            emailNormalized: normalizedEmail,
            // OAuth-created employees have no password. The invitation flow
            // always hashes the password supplied by the person accepting it.
            ...(oauth ? {} : { passwordHash: await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS) }),
            emailVerified: Boolean(oauth),
            authProviders: [oauth ? "google" : "password"],
            role: "individual",
            subscription: owner.subscription.toObject(),
        });
        logger_1.logger.info({ userId: user._id.toString(), organizationId: organization._id.toString() }, "Invitation accepted");
        return user;
    }
    catch (error) {
        await seat.releaseEmployeeSeat(organization._id);
        await Invitation_1.Invitation.updateOne({ _id: invitation._id, acceptedAt: now }, { $set: { acceptedAt: null } });
        if (error && typeof error === "object" && "code" in error && error.code === 11000) {
            if (oauth)
                throw new errors_1.AppError(409, "An account with this email already exists.", "EMAIL_IN_USE");
            throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
        }
        throw error;
    }
}
async function acceptInvitationByIdSession(input) {
    const normalizedEmail = normalizeEmail(input.email);
    if (normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const now = new Date();
    const invitation = await Invitation_1.Invitation.findOne({
        _id: input.invitationId,
        email: new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i"),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
    });
    if (!invitation)
        throw (0, errors_1.unauthorized)("Invitation is invalid or expired");
    return createSessionForUser(await acceptInvitationRecord(invitation, { ...input, email: normalizedEmail }));
}
async function acceptInvitation(input) {
    return publicUser(await createInvitedUser(input));
}
async function acceptInvitationSession(input) {
    return createSessionForUser(await createInvitedUser(input));
}
async function rotateRefreshToken(raw) {
    if (!raw || raw.length < 40)
        throw (0, errors_1.unauthorized)("Refresh token is invalid");
    const old = await RefreshToken_1.RefreshToken.findOne({ tokenHash: hashRefreshToken(raw) }).select("+tokenHash");
    if (!old)
        throw (0, errors_1.unauthorized)("Refresh token is invalid");
    if (old.revokedAt || old.expiresAt <= new Date()) {
        await RefreshToken_1.RefreshToken.updateMany({ familyId: old.familyId, revokedAt: null }, { revokedAt: new Date() });
        logger_1.logger.warn({ userId: old.userId.toString(), familyId: old.familyId }, old.revokedAt ? "Refresh token reuse detected" : "Refresh token expired");
        throw (0, errors_1.unauthorized)(old.revokedAt ? "Refresh token reuse detected" : "Refresh token has expired");
    }
    const user = await User_1.User.findById(old.userId).select("+passwordHash");
    if (!user || !user.isActive || !await hasActiveWorkspace(user)) {
        await RefreshToken_1.RefreshToken.updateMany({ familyId: old.familyId, revokedAt: null }, { revokedAt: new Date() });
        throw (0, errors_1.unauthorized)("This account is inactive");
    }
    if (user.passwordChangedAt && old.createdAt && old.createdAt < user.passwordChangedAt) {
        await RefreshToken_1.RefreshToken.updateMany({ userId: user._id, revokedAt: null }, { revokedAt: new Date() });
        throw (0, errors_1.unauthorized)("Your session has expired. Sign in again with your new password.");
    }
    const replacement = await createRefreshToken(old.userId, old.familyId);
    const result = await RefreshToken_1.RefreshToken.updateOne({ _id: old._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    if (!result.modifiedCount) {
        await RefreshToken_1.RefreshToken.updateMany({ familyId: old.familyId, revokedAt: null }, { revokedAt: new Date() });
        await RefreshToken_1.RefreshToken.deleteOne({ tokenHash: hashRefreshToken(replacement.raw) });
        throw (0, errors_1.unauthorized)("Refresh token reuse detected");
    }
    const replacementDoc = await RefreshToken_1.RefreshToken.findOne({ tokenHash: hashRefreshToken(replacement.raw) }).select("_id");
    old.replacedByTokenId = replacementDoc?._id ?? null;
    await old.save();
    const expired = user.subscription.status === "trialing" && user.subscription.trialEndsAt <= new Date();
    if (expired) {
        user.subscription.status = "trial_expired";
        await user.save();
    }
    return { user: publicUser(user), accessToken: accessToken(user), refreshToken: replacement.raw };
}
async function revokeRefreshToken(raw) {
    if (!raw)
        return;
    const tokenHash = hashRefreshToken(raw);
    await RefreshToken_1.RefreshToken.updateOne({ tokenHash, revokedAt: null }, { revokedAt: new Date() });
}
async function revokeAllRefreshTokens(userId) {
    const now = new Date();
    const active = await RefreshToken_1.RefreshToken.find({ userId, revokedAt: null }).select("familyId");
    if (active.length)
        await RefreshToken_1.RefreshToken.updateMany({ familyId: { $in: active.map((token) => token.familyId) }, revokedAt: null }, { revokedAt: now });
}
async function getCurrentUser(userId) {
    const user = await User_1.User.findById(userId).select("+passwordHash");
    if (!user)
        throw (0, errors_1.unauthorized)();
    if (user.subscription.status === "trialing" && user.subscription.trialEndsAt <= new Date()) {
        user.subscription.status = "trial_expired";
        await user.save();
    }
    return publicUser(user);
}
function escapeEmailForRegex(email) {
    return email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
async function updateProfile(userId, input) {
    const user = await User_1.User.findById(userId).select("+passwordHash");
    if (!user)
        throw (0, errors_1.unauthorized)();
    let pendingEmail = null;
    if (input.email !== undefined && input.email.toLowerCase() !== user.email.toLowerCase()) {
        pendingEmail = await requestEmailChange(user, input.email);
    }
    const update = {};
    if (input.name !== undefined)
        update.name = input.name;
    if (input.phone !== undefined)
        update.phone = input.phone;
    if (input.settings?.idleThresholdMinutes !== undefined)
        update["settings.idleThresholdMinutes"] = input.settings.idleThresholdMinutes;
    for (const [key, value] of Object.entries(input.settings?.notifications ?? {})) {
        update[`settings.notifications.${key}`] = value;
    }
    const updatedUser = Object.keys(update).length
        ? await User_1.User.findByIdAndUpdate(userId, { $set: update }, { new: true, runValidators: true }).select("+passwordHash")
        : user;
    if (!updatedUser)
        throw (0, errors_1.unauthorized)();
    return {
        user: publicUser(updatedUser),
        emailChange: pendingEmail ? { pendingEmail } : null,
    };
}
async function requestEmailChange(user, email) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail)
        throw (0, errors_1.badRequest)("A valid email address is required", "INVALID_EMAIL");
    if (normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const existing = await User_1.User.findOne({
        $and: [
            emailMatch(normalizedEmail),
            { _id: { $ne: user._id } },
        ],
    }).select("_id");
    if (existing)
        throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
    const now = new Date();
    await EmailChangeToken_1.EmailChangeToken.updateMany({ userId: user._id, usedAt: null, revokedAt: null }, { $set: { revokedAt: now } });
    const raw = (0, node_crypto_1.randomBytes)(RESET_TOKEN_LENGTH).toString("base64url");
    const tokenHash = hashResetToken(raw);
    const token = await EmailChangeToken_1.EmailChangeToken.create({
        userId: user._id,
        email: normalizedEmail,
        tokenHash,
        expiresAt: new Date(now.getTime() + (0, env_1.getConfig)().PASSWORD_RESET_TTL_MINUTES * 60_000),
    });
    try {
        await (0, email_1.sendEmailChangeVerification)({ to: normalizedEmail, token: raw });
    }
    catch (error) {
        await EmailChangeToken_1.EmailChangeToken.updateOne({ _id: token._id }, { $set: { revokedAt: new Date() } });
        throw error;
    }
    return normalizedEmail;
}
async function verifyEmailChange(input) {
    const tokenHash = hashResetToken(input.token);
    const now = new Date();
    const token = await EmailChangeToken_1.EmailChangeToken.findOne({
        tokenHash,
        usedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
    });
    if (!token)
        throw (0, errors_1.unauthorized)("Email verification link is invalid or expired");
    if (token.email === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const existing = await User_1.User.findOne({
        $and: [
            emailMatch(token.email),
            { _id: { $ne: token.userId } },
        ],
    }).select("_id");
    if (existing)
        throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
    const consumed = await EmailChangeToken_1.EmailChangeToken.findOneAndUpdate({ _id: token._id, usedAt: null, revokedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } }, { new: true });
    if (!consumed)
        throw (0, errors_1.unauthorized)("Email verification link is invalid or expired");
    try {
        const user = await User_1.User.findByIdAndUpdate(token.userId, {
            $set: {
                email: token.email,
                emailNormalized: token.email,
                emailVerified: true,
            },
        }, { new: true, runValidators: true });
        if (!user)
            throw (0, errors_1.unauthorized)("The account for this email change is unavailable");
    }
    catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === 11000)
            throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
        throw error;
    }
    await Promise.all([
        EmailChangeToken_1.EmailChangeToken.updateMany({ userId: token.userId, _id: { $ne: token._id }, usedAt: null, revokedAt: null }, { $set: { revokedAt: now } }),
        PasswordResetToken_1.PasswordResetToken.updateMany({ userId: token.userId, usedAt: null, revokedAt: null }, { $set: { revokedAt: now } }),
    ]);
    return { message: "Your email address has been verified and updated. You can now sign in with it." };
}
const RESET_TOKEN_LENGTH = 48;
function hashResetToken(token) {
    return (0, node_crypto_1.createHmac)("sha256", (0, env_1.getConfig)().JWT_REFRESH_SECRET).update(token).digest("hex");
}
async function createPasswordResetToken(target) {
    const config = (0, env_1.getConfig)();
    const raw = (0, node_crypto_1.randomBytes)(RESET_TOKEN_LENGTH).toString("base64url");
    const tokenHash = hashResetToken(raw);
    const expiresAt = new Date(Date.now() + config.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
    await PasswordResetToken_1.PasswordResetToken.create({
        ...target,
        tokenHash,
        expiresAt,
    });
    return raw;
}
async function forgotPassword(input) {
    const normalizedEmail = normalizeEmail(input.email);
    const adminEmail = (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase();
    if (normalizedEmail === adminEmail) {
        try {
            const admin = await operationsAuth.getOperationsAdmin();
            const raw = await createPasswordResetToken({ adminEmail: admin.email });
            try {
                await (0, email_1.sendPasswordResetEmail)({ to: admin.email, token: raw });
            }
            catch (error) {
                await PasswordResetToken_1.PasswordResetToken.deleteOne({ tokenHash: hashResetToken(raw) });
                throw error;
            }
        }
        catch (error) {
            // Never expose account existence or delivery configuration through
            // the response. Operators get the actionable log entry instead.
            logger_1.logger.error({ err: error, target: "platform-admin" }, "Password reset email could not be sent");
        }
    }
    else {
        const user = await User_1.User.findOne(userEmailFilter(normalizedEmail));
        if (user) {
            const raw = await createPasswordResetToken({ userId: user._id });
            try {
                await (0, email_1.sendPasswordResetEmail)({ to: user.email, token: raw });
            }
            catch (error) {
                await PasswordResetToken_1.PasswordResetToken.deleteOne({ tokenHash: hashResetToken(raw) });
                logger_1.logger.error({ err: error, userId: user._id.toString() }, "Password reset email could not be sent");
            }
        }
    }
    // Always return the same response without revealing whether the email
    // exists or whether the mail provider accepted the message.
    return { message: "If an account exists for this email, a password reset link has been sent." };
}
async function resetPassword(input) {
    const tokenHash = hashResetToken(input.token);
    const now = new Date();
    const record = await PasswordResetToken_1.PasswordResetToken.findOneAndUpdate({
        tokenHash,
        usedAt: null,
        revokedAt: null,
        expiresAt: { $gt: now },
    }, { $set: { usedAt: now } }, { new: true }).select("+tokenHash");
    if (!record)
        throw (0, errors_1.unauthorized)("Reset token is invalid or expired");
    if (record.adminEmail) {
        const admin = await OperationsAdmin_1.OperationsAdmin.findById("platform-admin").select("+passwordHash");
        if (!admin || admin.email !== record.adminEmail) {
            await PasswordResetToken_1.PasswordResetToken.updateOne({ _id: record._id }, { revokedAt: now });
            throw (0, errors_1.unauthorized)("Reset token is invalid or expired");
        }
        admin.passwordHash = await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS);
        admin.passwordChangedAt = new Date(Math.max(now.getTime(), admin.passwordChangedAt.getTime() + 1));
        await admin.save();
        await PasswordResetToken_1.PasswordResetToken.updateMany({
            adminEmail: record.adminEmail,
            _id: { $ne: record._id },
            usedAt: null,
            revokedAt: null,
        }, { revokedAt: now });
        logger_1.logger.info({ target: "platform-admin" }, "Platform administrator password reset");
    }
    else {
        const user = await User_1.User.findOne({ _id: record.userId, isActive: true }).select("+passwordHash");
        if (!user) {
            await PasswordResetToken_1.PasswordResetToken.updateOne({ _id: record._id }, { revokedAt: now });
            throw (0, errors_1.unauthorized)("Reset token is invalid or expired");
        }
        user.passwordHash = await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS);
        user.passwordChangedAt = new Date(Math.max(now.getTime(), user.passwordChangedAt?.getTime?.() ?? 0));
        if (!Array.isArray(user.authProviders))
            user.authProviders = [];
        if (!user.authProviders.includes("password"))
            user.authProviders.push("password");
        await user.save();
        await PasswordResetToken_1.PasswordResetToken.updateMany({
            userId: record.userId,
            _id: { $ne: record._id },
            usedAt: null,
            revokedAt: null,
        }, { revokedAt: now });
        await RefreshToken_1.RefreshToken.updateMany({ userId: record.userId, revokedAt: null }, { revokedAt: now });
        logger_1.logger.info({ userId: user._id.toString() }, "Password reset completed");
    }
    return { message: "Your password has been reset. You can sign in with your new password." };
}
async function changePassword(userId, input) {
    const user = await User_1.User.findById(userId).select("+passwordHash");
    if (!user || !user.isActive)
        throw (0, errors_1.unauthorized)();
    if (!user.passwordHash) {
        throw new errors_1.AppError(400, "This account signs in with Google. Use the password reset link to set a password.", "PASSWORD_NOT_SET");
    }
    if (!await bcryptjs_1.compare(input.currentPassword, user.passwordHash)) {
        throw new errors_1.AppError(401, "Current password is incorrect", "INVALID_PASSWORD");
    }
    if (input.currentPassword === input.newPassword) {
        throw (0, errors_1.badRequest)("Choose a password that is different from your current password", "PASSWORD_UNCHANGED");
    }
    user.passwordHash = await bcryptjs_1.hash(input.newPassword, BCRYPT_ROUNDS);
    user.passwordChangedAt = new Date();
    if (!Array.isArray(user.authProviders))
        user.authProviders = [];
    if (!user.authProviders.includes("password"))
        user.authProviders.push("password");
    await user.save();
    await RefreshToken_1.RefreshToken.updateMany({ userId: user._id, revokedAt: null }, { revokedAt: new Date() });
    logger_1.logger.info({ userId: user._id.toString() }, "Password changed; all refresh sessions revoked");
    return { message: "Your password has been changed. Please sign in again." };
}

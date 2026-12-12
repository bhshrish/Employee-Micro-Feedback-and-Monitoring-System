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
const operationsAuth = require("./operations-auth.service");
const errors_1 = require("../utils/errors");
const { hasActiveWorkspace } = require("../utils/active-workspace");
const BCRYPT_ROUNDS = 12;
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
    return {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        phone: user.phone ?? null,
        organizationId: user.organizationId.toString(),
        teamId: user.teamId?.toString() ?? null,
        role: user.role,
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
    const accountType = input.accountType || "individual";
    if (input.email.trim().toLowerCase() === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    if (await User_1.User.exists({ email: input.email }))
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
    });
    const team = await Team_1.Team.create({ organizationId: organization._id, name: "General" });
    let user;
    try {
        user = await User_1.User.create({
            _id: ownerId,
            organizationId: organization._id,
            teamId: team._id,
            name: input.name.trim(),
            email: input.email,
            passwordHash: await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS),
            role: accountType,
            subscription: { plan: "Team", status: "trialing", trialEndsAt: new Date(Date.now() + 14 * 86_400_000) },
        });
    }
    catch (error) {
        await Team_1.Team.deleteOne({ _id: team._id });
        await Organization_1.Organization.deleteOne({ _id: organization._id });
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
    if (input.email.trim().toLowerCase() === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.unauthorized)("Email or password is incorrect");
    const user = await User_1.User.findOne({ email: input.email }).select("+passwordHash");
    if (!user || !user.isActive || !(await bcryptjs_1.compare(input.password, user.passwordHash)))
        throw (0, errors_1.unauthorized)("Email or password is incorrect");
    if (input.accountType && user.role !== input.accountType)
        throw (0, errors_1.unauthorized)("Email or password is incorrect");
    if (!await hasActiveWorkspace(user))
        throw (0, errors_1.unauthorized)("This workspace is inactive");
    return createSessionForUser(user);
}
async function signinWithOAuth({ provider, subject, email, emailVerified, name: providerName, accountType = "individual" }) {
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!normalizedEmail || !emailVerified)
        throw new errors_1.AppError(401, "Google must provide a verified email address.", "OAUTH_EMAIL_UNVERIFIED");

    let identity = await OAuthIdentity_1.OAuthIdentity.findOne({ provider, subject });
    let user = null;
    if (identity) {
        user = await User_1.User.findById(identity.userId);
        if (!user)
            throw new errors_1.AppError(401, "The linked employee account is unavailable.", "OAUTH_IDENTITY_UNAVAILABLE");
    } else {
        user = await User_1.User.findOne({
            email: new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i"),
        });
        if (!user) {
            if (accountType === "business") {
                const accountName = typeof providerName === "string" ? providerName.trim() : "";
                user = await createOwnerAccount({
                    name: accountName.length >= 2 ? accountName.slice(0, 100) : normalizedEmail.slice(0, 100),
                    email: normalizedEmail,
                    password: (0, node_crypto_1.randomBytes)(48).toString("base64url"),
                    accountType: "business",
                });
            } else {
                const now = new Date();
                const emailPattern = new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i");
                const invitation = await Invitation_1.Invitation.findOneAndUpdate({
                    email: emailPattern,
                    acceptedAt: null,
                    expiresAt: { $gt: now },
                }, { $set: { acceptedAt: now } }, { new: false });
                if (!invitation)
                    throw new errors_1.AppError(404, "No employee account or pending invitation was found for this Google email.", "OAUTH_NO_ACCOUNT");

                const accountName = typeof providerName === "string" ? providerName.trim() : "";
                const name = accountName.length >= 2 ? accountName.slice(0, 100) : normalizedEmail.slice(0, 100);
                try {
                    user = await createUserFromInvitation(invitation, {
                        name,
                        email: normalizedEmail,
                        password: (0, node_crypto_1.randomBytes)(48).toString("base64url"),
                    }, now, true);
                } catch (error) {
                    if (error?.code === "EMAIL_IN_USE") {
                        user = await User_1.User.findOne({
                            email: new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i"),
                        });
                        if (!user)
                            throw new errors_1.AppError(409, "An account with this email already exists.", "OAUTH_ACCOUNT_EXISTS");
                    } else {
                        throw error;
                    }
                }
            }
        }
    }

    if (!user.isActive)
        throw new errors_1.AppError(403, user.role === "business" ? "This business account is inactive." : "This employee account is inactive.", "OAUTH_ACCOUNT_INACTIVE");
    if (accountType === "business" && user.role !== "business")
        throw new errors_1.AppError(403, "Google sign-in is available only for business accounts.", "OAUTH_BUSINESS_ONLY");
    if (accountType === "individual" && user.role !== "individual")
        throw new errors_1.AppError(403, "Google sign-in is available only for employee accounts.", "OAUTH_EMPLOYEE_ONLY");
    if (!await hasActiveWorkspace(user))
        throw new errors_1.AppError(403, user.role === "business" ? "This business workspace is inactive or unavailable." : "This employee workspace is inactive.", "OAUTH_WORKSPACE_INACTIVE");

    if (!identity) {
        try {
            identity = await OAuthIdentity_1.OAuthIdentity.create({
                provider,
                subject,
                userId: user._id,
                email: normalizedEmail,
            });
        } catch (error) {
            if (error?.code !== 11000)
                throw error;
            identity = await OAuthIdentity_1.OAuthIdentity.findOne({ provider, subject });
            if (!identity || identity.userId.toString() !== user._id.toString())
                throw new errors_1.AppError(409, "This Google account is already linked to another employee.", "OAUTH_IDENTITY_CONFLICT");
        }
    }
    return createSessionForUser(user);
}
async function createInvitedUser(input) {
    if (input.email.trim().toLowerCase() === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const tokenHash = hashRefreshToken(input.token);
    const now = new Date();
    const invitation = await Invitation_1.Invitation.findOneAndUpdate({ tokenHash, email: input.email, acceptedAt: null, expiresAt: { $gt: now } }, { $set: { acceptedAt: now } }, { new: false });
    if (!invitation)
        throw (0, errors_1.unauthorized)("Invitation is invalid or expired");
    return createUserFromInvitation(invitation, input, now);
}
async function createUserFromInvitation(invitation, input, acceptedAt, oauth = false) {
    try {
        if (await User_1.User.exists({ email: input.email })) {
            if (oauth)
                throw new errors_1.AppError(409, "An account with this email already exists.", "EMAIL_IN_USE");
            throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
        }
        const organization = await Organization_1.Organization.findById(invitation.organizationId).select("ownerId isActive");
        if (!organization || organization.isActive === false) {
            if (oauth)
                throw new errors_1.AppError(403, "This workspace is inactive or unavailable.", "OAUTH_WORKSPACE_INACTIVE");
            throw (0, errors_1.unauthorized)("This workspace is inactive");
        }
        const owner = await User_1.User.findById(organization.ownerId);
        if (!owner) {
            if (oauth)
                throw new errors_1.AppError(403, "The invited employee workspace is unavailable.", "OAUTH_WORKSPACE_INACTIVE");
            throw (0, errors_1.unauthorized)("Workspace owner account is unavailable");
        }
        const user = await User_1.User.create({
            organizationId: invitation.organizationId,
            teamId: invitation.teamId,
            name: input.name.trim(),
            email: input.email,
            passwordHash: await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS),
            role: "individual",
            subscription: owner.subscription.toObject(),
        });
        return user;
    }
    catch (error) {
        await Invitation_1.Invitation.updateOne({ _id: invitation._id, acceptedAt }, { $set: { acceptedAt: null } });
        throw error;
    }
}
async function acceptInvitationByIdSession(input) {
    if (input.email.trim().toLowerCase() === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const now = new Date();
    const invitation = await Invitation_1.Invitation.findOneAndUpdate({
        _id: input.invitationId,
        email: input.email,
        acceptedAt: null,
        expiresAt: { $gt: now },
    }, { $set: { acceptedAt: now } }, { new: false });
    if (!invitation)
        throw (0, errors_1.unauthorized)("Invitation is invalid or expired");
    return createSessionForUser(await createUserFromInvitation(invitation, input, now));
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
        throw (0, errors_1.unauthorized)(old.revokedAt ? "Refresh token reuse detected" : "Refresh token has expired");
    }
    const user = await User_1.User.findById(old.userId);
    if (!user || !user.isActive || !await hasActiveWorkspace(user)) {
        await RefreshToken_1.RefreshToken.updateMany({ familyId: old.familyId, revokedAt: null }, { revokedAt: new Date() });
        throw (0, errors_1.unauthorized)("This account is inactive");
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
    const user = await User_1.User.findById(userId);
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
    const user = await User_1.User.findById(userId);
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
        ? await User_1.User.findByIdAndUpdate(userId, { $set: update }, { new: true, runValidators: true })
        : user;
    if (!updatedUser)
        throw (0, errors_1.unauthorized)();
    return {
        user: publicUser(updatedUser),
        emailChange: pendingEmail ? { pendingEmail } : null,
    };
}
async function requestEmailChange(user, email) {
    const normalizedEmail = email.trim().toLowerCase();
    if (normalizedEmail === (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase())
        throw (0, errors_1.conflict)("This email is reserved for the platform administrator", "EMAIL_RESERVED");
    const existing = await User_1.User.findOne({
        email: new RegExp(`^${escapeEmailForRegex(normalizedEmail)}$`, "i"),
        _id: { $ne: user._id },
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
        email: new RegExp(`^${escapeEmailForRegex(token.email)}$`, "i"),
        _id: { $ne: token.userId },
    }).select("_id");
    if (existing)
        throw (0, errors_1.conflict)("An account with this email already exists", "EMAIL_IN_USE");
    const consumed = await EmailChangeToken_1.EmailChangeToken.findOneAndUpdate({ _id: token._id, usedAt: null, revokedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } }, { new: true });
    if (!consumed)
        throw (0, errors_1.unauthorized)("Email verification link is invalid or expired");
    try {
        const user = await User_1.User.findByIdAndUpdate(token.userId, { $set: { email: token.email } }, { new: true, runValidators: true });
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
    const escapedEmail = escapeEmailForRegex(input.email.trim());
    const normalizedEmail = input.email.trim().toLowerCase();
    const adminEmail = (0, env_1.getConfig)().OPS_ADMIN_EMAIL.toLowerCase();
    if (normalizedEmail === adminEmail) {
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
    else {
        const user = await User_1.User.findOne({ email: new RegExp(`^${escapedEmail}$`, "i") });
        if (user) {
            const raw = await createPasswordResetToken({ userId: user._id });
            try {
                await (0, email_1.sendPasswordResetEmail)({ to: user.email, token: raw });
            }
            catch (error) {
                await PasswordResetToken_1.PasswordResetToken.deleteOne({ tokenHash: hashResetToken(raw) });
                throw error;
            }
        }
    }
    // Always succeed without revealing whether the email exists.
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
    }
    else {
        const user = await User_1.User.findOne({ _id: record.userId, isActive: true }).select("+passwordHash");
        if (!user) {
            await PasswordResetToken_1.PasswordResetToken.updateOne({ _id: record._id }, { revokedAt: now });
            throw (0, errors_1.unauthorized)("Reset token is invalid or expired");
        }
        user.passwordHash = await bcryptjs_1.hash(input.password, BCRYPT_ROUNDS);
        await user.save();
        await PasswordResetToken_1.PasswordResetToken.updateMany({
            userId: record.userId,
            _id: { $ne: record._id },
            usedAt: null,
            revokedAt: null,
        }, { revokedAt: now });
        await RefreshToken_1.RefreshToken.updateMany({ userId: record.userId, revokedAt: null }, { revokedAt: now });
    }
    return { message: "Your password has been reset. You can sign in with your new password." };
}

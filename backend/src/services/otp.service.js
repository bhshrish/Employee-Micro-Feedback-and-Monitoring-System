"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeDestination = normalizeDestination;
exports.emailPattern = emailPattern;
exports.hashCode = hashCode;
exports.matchesCode = matchesCode;
exports.invitationTokenHash = invitationTokenHash;
exports.ensurePurposeAllowed = ensurePurposeAllowed;
exports.requestOtp = requestOtp;
exports.verifyOtp = verifyOtp;
exports.requestAdminOtp = requestAdminOtp;
const { createHmac, randomInt, timingSafeEqual, randomBytes } = require("node:crypto");
const { getConfig } = require("../config/env");
const { OtpChallenge } = require("../models/OtpChallenge");
const { User } = require("../models/User");
const { Invitation } = require("../models/Invitation");
const { sendOtpEmail } = require("./email.service");
const { sendSms } = require("./sms.service");
const auth = require("./auth.service");
const operationsAuth = require("./operations-auth.service");
const { AppError, unauthorized, notFound } = require("../utils/errors");
const { hasActiveWorkspace } = require("../utils/active-workspace");
const OTP_TTL_MS = 5 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;
function normalizeDestination(input) {
    const channel = input.channel || "email";
    if (channel === "email")
        return { channel, destination: input.email.trim().toLowerCase() };
    const destination = input.phone.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(destination))
        throw new AppError(400, "Enter a phone number in international E.164 format.", "INVALID_PHONE");
    return { channel, destination };
}
function emailPattern(email) {
    return new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
}
function hashCode(destination, purpose, code, channel = "email") {
    return createHmac("sha256", getConfig().JWT_REFRESH_SECRET)
        .update(`${channel}:${purpose}:${destination}:${code}`)
        .digest("hex");
}
function matchesCode(expected, actual) {
    const left = Buffer.from(expected, "hex");
    const right = Buffer.from(actual, "hex");
    return left.length === right.length && timingSafeEqual(left, right);
}
function invitationTokenHash(token) {
    return createHmac("sha256", getConfig().JWT_REFRESH_SECRET).update(token).digest("hex");
}
async function ensurePurposeAllowed(destination, purpose, payload, channel) {
    if (purpose === "signin") {
        const filter = {
            ...(channel === "sms" ? { phone: destination } : { email: emailPattern(destination) }),
            isActive: true,
        };
        return Boolean(await User.findOne(filter).select("_id"));
    }
    if (purpose === "invitation") {
        if (channel !== "email")
            throw new AppError(400, "Invitation verification requires the invited email address.", "EMAIL_REQUIRED");
        const invite = await Invitation.findOne({
            tokenHash: invitationTokenHash(payload.invitationToken),
            email: emailPattern(destination),
            acceptedAt: null,
            expiresAt: { $gt: new Date() },
        }).select("email");
        if (!invite)
            throw unauthorized("Invitation is invalid or expired");
        return { email: invite.email };
    }
    return purpose === "admin" &&
        channel === "email" &&
        destination === getConfig().OPS_ADMIN_EMAIL.toLowerCase();
}
async function requestOtp(input) {
    const { channel, destination } = normalizeDestination(input);
    const purpose = input.purpose;
    const filter = { channel, destination, purpose };
    const prior = await OtpChallenge.findOne(filter).select("resendAfter");
    const now = new Date();
    if (prior && prior.resendAfter > now)
        throw new AppError(429, "Please wait before requesting another code.", "OTP_COOLDOWN");
    const allowed = await ensurePurposeAllowed(destination, purpose, input, channel);
    if (!allowed) {
        return { message: "If the account can sign in, a verification code has been sent.", expiresInSeconds: 300, resendAfterSeconds: 60 };
    }
    const code = String(randomInt(100000, 1000000));
    const challenge = {
        ...filter,
        codeHash: hashCode(destination, purpose, code, channel),
        payload: purpose === "invitation"
            ? { invitationToken: input.invitationToken.trim(), invitationEmail: allowed.email }
            : {},
        attempts: 0,
        resendAfter: new Date(now.getTime() + RESEND_COOLDOWN_MS),
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        consumedAt: null,
    };
    const savedChallenge = await OtpChallenge.findOneAndUpdate(filter, { $set: challenge }, { upsert: true, new: true, runValidators: true });
    try {
        if (channel === "email")
            await sendOtpEmail({ to: destination, code, expiresInMinutes: 5 });
        else
            await sendSms({ to: destination, message: `Your CalmWork verification code is ${code}. It expires in 5 minutes.` });
    }
    catch (error) {
        await OtpChallenge.deleteOne({ _id: savedChallenge._id });
        throw error;
    }
    return { message: "If the account can sign in, a verification code has been sent.", expiresInSeconds: 300, resendAfterSeconds: 60 };
}
async function verifyOtp(input) {
    const { channel, destination } = normalizeDestination(input);
    const purpose = input.purpose;
    const now = new Date();
    const challenge = await OtpChallenge.findOneAndUpdate({
        channel,
        destination,
        purpose,
        consumedAt: null,
        expiresAt: { $gt: now },
        attempts: { $lt: MAX_ATTEMPTS },
    }, { $inc: { attempts: 1 } }, { new: true }).select("+codeHash");
    if (!challenge)
        throw unauthorized("The code is invalid, expired, or has reached its attempt limit.");
    const candidateHash = hashCode(destination, purpose, input.code, channel);
    if (!matchesCode(challenge.codeHash, candidateHash))
        throw unauthorized("The code is incorrect.");
    const consumed = await OtpChallenge.updateOne({
        _id: challenge._id,
        consumedAt: null,
        attempts: challenge.attempts,
    }, { $set: { consumedAt: now } });
    if (consumed.modifiedCount !== 1)
        throw unauthorized("This code has already been used.");
    if (purpose === "admin") {
        if (channel !== "email" || destination !== getConfig().OPS_ADMIN_EMAIL.toLowerCase())
            throw unauthorized();
        return { admin: true };
    }
    if (purpose === "invitation") {
        await auth.acceptInvitation({
            token: challenge.payload.invitationToken,
            email: challenge.payload.invitationEmail,
            name: input.name.trim(),
            password: randomBytes(48).toString("base64url"),
        });
    }
    const userFilter = channel === "sms" ? { phone: destination } : { email: emailPattern(destination) };
    const user = await User.findOne({ ...userFilter, isActive: true });
    const accountType = challenge.payload?.accountType ?? input.accountType;
    if (
        (input.accountType && challenge.payload?.accountType && input.accountType !== challenge.payload.accountType) ||
        !user ||
        (accountType && user.role !== accountType) ||
        !await hasActiveWorkspace(user)
    )
        throw notFound("Account is unavailable");
    return auth.createSessionForUser(user);
}
async function verifyTeamInviteCode(input) {
    const { destination } = normalizeDestination({ channel: "email", email: input.email });
    const now = new Date();
    const challenge = await OtpChallenge.findOneAndUpdate({
        channel: "email",
        destination,
        purpose: "team-invite",
        consumedAt: null,
        expiresAt: { $gt: now },
        attempts: { $lt: MAX_ATTEMPTS },
    }, { $inc: { attempts: 1 } }, { new: true }).select("+codeHash");
    if (!challenge)
        throw unauthorized("The invitation code is invalid, expired, or has reached its attempt limit.");
    const candidateHash = hashCode(destination, "team-invite", input.code);
    if (!matchesCode(challenge.codeHash, candidateHash))
        throw unauthorized("The invitation code is incorrect.");
    const consumed = await OtpChallenge.updateOne({
        _id: challenge._id,
        consumedAt: null,
        attempts: challenge.attempts,
    }, { $set: { consumedAt: now } });
    if (consumed.modifiedCount !== 1)
        throw unauthorized("This invitation code has already been used.");
    try {
        return await auth.acceptInvitationByIdSession({
            invitationId: challenge.payload.invitationId,
            email: destination,
            name: input.name,
            password: input.password,
        });
    }
    catch (error) {
        await OtpChallenge.updateOne({ _id: challenge._id, consumedAt: now }, { $set: { consumedAt: null } });
        throw error;
    }
}
async function requestAdminOtp(email) {
    const destination = email.trim().toLowerCase();
    const configured = getConfig().OPS_ADMIN_EMAIL.toLowerCase();
    if (destination !== configured)
        return { message: "If the administrator address is configured, a verification code has been sent.", expiresInSeconds: 300, resendAfterSeconds: 60 };
    await operationsAuth.getOperationsAdmin();
    return requestOtp({ email: destination, channel: "email", purpose: "admin" });
}
module.exports = { requestOtp, verifyOtp, verifyTeamInviteCode, requestAdminOtp, hashCode, emailPattern };

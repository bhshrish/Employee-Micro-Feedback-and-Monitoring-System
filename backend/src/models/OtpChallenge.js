"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OtpChallenge = void 0;
const mongoose_1 = require("mongoose");
const otpChallengeSchema = new mongoose_1.Schema({
    destination: { type: String, required: true, lowercase: true, trim: true },
    channel: { type: String, enum: ["email", "sms"], default: "email", required: true },
    purpose: { type: String, required: true, enum: ["signin", "invitation", "team-invite", "admin"] },
    codeHash: { type: String, required: true, select: false },
    payload: { type: mongoose_1.Schema.Types.Mixed, default: {} },
    attempts: { type: Number, min: 0, default: 0 },
    resendAfter: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
}, { timestamps: true });
otpChallengeSchema.index({ channel: 1, destination: 1, purpose: 1 }, { unique: true });
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
exports.OtpChallenge = mongoose_1.models.OtpChallenge || (0, mongoose_1.model)("OtpChallenge", otpChallengeSchema);

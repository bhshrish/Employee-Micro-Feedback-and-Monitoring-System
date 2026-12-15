"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.User = void 0;
const mongoose_1 = require("mongoose");
const userSchema = new mongoose_1.Schema({
    organizationId: { type: mongoose_1.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    teamId: { type: mongoose_1.Schema.Types.ObjectId, ref: "Team", default: null },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    emailNormalized: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true, default: undefined },
    passwordHash: { type: String, required: false, select: false },
    passwordChangedAt: { type: Date, default: null },
    emailVerified: { type: Boolean, default: false },
    authProviders: { type: [String], enum: ["password", "google"], default: [] },
    role: { type: String, enum: ["individual", "business", "admin"], default: "individual", required: true },
    isActive: { type: Boolean, default: true, index: true },
    subscription: {
        plan: { type: String, enum: ["Starter", "Team", "Business"], default: "Team" },
        status: { type: String, enum: ["trialing", "trial_expired", "active", "canceled"], default: "trialing" },
        trialEndsAt: { type: Date, required: true },
        razorpaySubscriptionId: { type: String, default: null },
        razorpayPlanId: { type: String, default: null, select: false },
        stripeCustomerId: { type: String, default: null, select: false },
        stripeSubscriptionId: { type: String, default: null },
        cancelAtPeriodEnd: { type: Boolean, default: false },
        currentPeriodEnd: { type: Date, default: null },
    },
    settings: {
        idleThresholdMinutes: { type: Number, min: 1, max: 30, default: 5 },
        notifications: {
            weeklyPulse: { type: Boolean, default: true },
            idlePrompt: { type: Boolean, default: true },
            productUpdates: { type: Boolean, default: false },
        },
    },
}, { timestamps: true, minimize: false });
userSchema.index({ organizationId: 1, teamId: 1 });
userSchema.index({ phone: 1 }, { unique: true, sparse: true });
// Emails are stored normalized so a second account cannot be created with a
// different letter case. `sparse` keeps legacy rows without the field valid
// until the repair script backfills them.
userSchema.index({ emailNormalized: 1 }, { unique: true, sparse: true });
userSchema.pre("validate", function normalizeEmail(next) {
    if (typeof this.email === "string") {
        this.email = this.email.trim().toLowerCase();
        this.emailNormalized = this.email;
    }
    next();
});
exports.User = mongoose_1.models.User || (0, mongoose_1.model)("User", userSchema);

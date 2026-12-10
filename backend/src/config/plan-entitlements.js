"use strict";
const PLAN_ENTITLEMENTS = {
    Starter: { employeeLimit: 25, teamLimit: 3 },
    Team: { employeeLimit: undefined, teamLimit: undefined },
    Business: { employeeLimit: null, teamLimit: null },
};
const TRIAL_ENTITLEMENTS = { employeeLimit: 150, teamLimit: 15 };
function planEntitlements(plan, config) {
    const entitlements = PLAN_ENTITLEMENTS[plan];
    if (!entitlements)
        throw new Error("Unknown subscription plan");
    return plan === "Team"
        ? { ...entitlements, employeeLimit: config.TEAM_MAX_EMPLOYEES }
        : { ...entitlements };
}
function effectiveEntitlements(subscription, config, now = new Date()) {
    if (subscription.status === "trialing" && subscription.trialEndsAt > now)
        return { ...TRIAL_ENTITLEMENTS, isTrial: true };
    return { ...planEntitlements(subscription.plan, config), isTrial: false };
}
module.exports = { PLAN_ENTITLEMENTS, TRIAL_ENTITLEMENTS, planEntitlements, effectiveEntitlements };

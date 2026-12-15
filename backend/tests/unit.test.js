import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { describe, it } from "vitest";
import { createApp } from "../src/app";
import { pulseWeekRange, weekStart } from "../src/utils/week";
import { pulseSchema, signinSchema, signupSchema } from "../src/schemas";
import { calculateBurnoutScore, calculateResponseBurnoutScore } from "../src/services/burnout";
import oauthService from "../src/services/oauth.service";
import { getConfig } from "../src/config/env";
const pulseAnswers = {
    mood: 4,
    stress: 2,
    workload: 3,
    exhaustion: 2,
    recovery: 4,
    control: 4,
    support: 5,
};
describe("CORS", () => {
    it("allows preflight requests when a configured origin has a trailing slash", async () => {
        const previousCorsOrigins = process.env.CORS_ORIGINS;
        const origin = "https://employee-micro-feedback-and-monitor-omega.vercel.app";
        process.env.CORS_ORIGINS = `${origin}/`;
        try {
            let databaseConnectionAttempted = false;
            const response = await request(createApp({
                ensureDatabaseConnected: async () => {
                    databaseConnectionAttempted = true;
                },
            }))
                .options("/api/v1/auth/signin")
                .set("Origin", origin)
                .set("Access-Control-Request-Method", "POST")
                .set("Access-Control-Request-Headers", "content-type")
                .expect(204);
            assert.equal(response.headers["access-control-allow-origin"], origin);
            assert.equal(response.headers["access-control-allow-credentials"], "true");
            assert.equal(databaseConnectionAttempted, false);
        }
        finally {
            if (previousCorsOrigins === undefined)
                delete process.env.CORS_ORIGINS;
            else
                process.env.CORS_ORIGINS = previousCorsOrigins;
        }
    });
    it("includes CORS headers when the database connection fails", async () => {
        const previousCorsOrigins = process.env.CORS_ORIGINS;
        const origin = "https://employee-micro-feedback-and-monitor-omega.vercel.app";
        process.env.CORS_ORIGINS = origin;
        try {
            const response = await request(createApp({
                ensureDatabaseConnected: async () => {
                    throw new mongoose.Error.MongooseServerSelectionError("database unavailable");
                },
            }))
                .post("/api/v1/auth/signin")
                .send({ email: "person@example.test", password: "example-password" })
                .set("Origin", origin)
                .expect(503);
            assert.equal(response.headers["access-control-allow-origin"], origin);
            assert.equal(response.headers["access-control-allow-credentials"], "true");
            assert.equal(response.body.error.code, "DATABASE_UNAVAILABLE");
            assert.equal(response.body.error.message, "Database is temporarily unavailable");
        }
        finally {
            if (previousCorsOrigins === undefined)
                delete process.env.CORS_ORIGINS;
            else
                process.env.CORS_ORIGINS = previousCorsOrigins;
        }
    });
    it("keeps liveness independent of MongoDB and reports readiness as unavailable", async () => {
        const app = createApp({
            ensureDatabaseConnected: async () => {
                throw new Error("database unavailable");
            },
        });
        await request(app).get("/health").expect(200).expect({ status: "ok" });
        await request(app).get("/health/live").expect(200).expect({ status: "ok" });
        await request(app).get("/health/ready").expect(503).expect({
            status: "not_ready",
            dependencies: { mongodb: "unavailable" },
        });
    });
    it("rejects OAuth callbacks without a matching browser state cookie", async () => {
        const response = await request(createApp({
            ensureDatabaseConnected: async () => {},
        }))
            .get("/api/v1/auth/oauth/google/callback")
            .query({ state: "attacker-controlled-state", code: "authorization-code" })
            .expect(303);
        assert.match(response.headers.location, /oauth_error=invalid_state/);
        assert.ok(response.headers["set-cookie"].some((cookie) =>
            cookie.startsWith("calmwork_oauth_state_google=;")));
    });
    it("redirects back to sign-in when Google sign-in is not configured", async () => {
        const keys = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI"];
        const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
        for (const key of keys)
            delete process.env[key];
        try {
            const response = await request(createApp({
                ensureDatabaseConnected: async () => {},
            }))
                .get("/api/v1/auth/oauth/google")
                .query({ accountType: "individual" })
                .expect(303);
            assert.match(response.headers.location, /\/login\?oauth_provider=google&oauth_error=not_configured$/);
        }
        finally {
            for (const key of keys) {
                if (previous[key] === undefined)
                    delete process.env[key];
                else
                    process.env[key] = previous[key];
            }
        }
    });
});
describe("validation and date utilities", () => {
    it("requires secure OAuth callback URLs registered for the exact provider route", () => {
        const googleSettings = {
            NODE_ENV: "development",
            GOOGLE_OAUTH_CLIENT_ID: "google-client",
            GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
            GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:4000/api/v1/auth/oauth/google/callback",
        };
        assert.doesNotThrow(() => oauthService.providerSettings("google", googleSettings));
        assert.throws(
            () => oauthService.providerSettings("google", {
                ...googleSettings,
                GOOGLE_OAUTH_REDIRECT_URI: "https://attacker.example/callback",
            }),
            (error) => error.code === "OAUTH_NOT_CONFIGURED",
        );
        assert.throws(
            () => oauthService.providerSettings("google", {
                ...googleSettings,
                NODE_ENV: "production",
                GOOGLE_OAUTH_REDIRECT_URI: "http://localhost:4000/api/v1/auth/oauth/google/callback",
            }),
            (error) => error.code === "OAUTH_NOT_CONFIGURED",
        );
    });
    it("treats empty Google OAuth env vars as not configured", () => {
        const keys = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_OAUTH_REDIRECT_URI"];
        const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
        try {
            process.env.GOOGLE_OAUTH_CLIENT_ID = "";
            process.env.GOOGLE_OAUTH_CLIENT_SECRET = "  ";
            process.env.GOOGLE_OAUTH_REDIRECT_URI = "";
            const config = getConfig();
            assert.equal(config.GOOGLE_OAUTH_CLIENT_ID, undefined);
            assert.equal(config.GOOGLE_OAUTH_CLIENT_SECRET, undefined);
            assert.equal(config.GOOGLE_OAUTH_REDIRECT_URI, undefined);
            assert.throws(() => oauthService.providerSettings("google", config), (error) => error.code === "OAUTH_NOT_CONFIGURED");
        }
        finally {
            for (const key of keys) {
                if (previous[key] === undefined)
                    delete process.env[key];
                else
                    process.env[key] = previous[key];
            }
        }
        assert.throws(
            () => oauthService.providerSettings("google", {
                NODE_ENV: "development",
                GOOGLE_OAUTH_CLIENT_ID: "google-client",
                GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
                GOOGLE_OAUTH_REDIRECT_URI: "not-a-url",
            }),
            (error) => error.code === "OAUTH_NOT_CONFIGURED",
        );
    });
    it("does not support Apple OAuth", () => {
        assert.throws(
            () => oauthService.providerSettings("apple", {}),
            (error) => error.code === "OAUTH_PROVIDER_NOT_FOUND",
        );
    });
    it("only returns OAuth origins configured for the frontend", () => {
        const config = {
            FRONTEND_URL: "https://app.example.test",
            CORS_ORIGINS: "https://preview.example.test/, http://localhost:3000",
        };
        assert.equal(oauthService.resolveReturnOrigin("https://app.example.test", config), "https://app.example.test");
        assert.equal(oauthService.resolveReturnOrigin("https://preview.example.test/login", config), "https://preview.example.test");
        assert.equal(oauthService.resolveReturnOrigin("https://attacker.example", config), null);
        assert.equal(oauthService.resolveReturnOrigin("javascript:alert(1)", config), null);
        assert.equal(oauthService.resolveReturnOrigin("", config), null);
        assert.equal(oauthService.resolveReturnOrigin(undefined, config), null);
        assert.equal(
            oauthService.resolveReturnOrigin("http://localhost:3000", {
                FRONTEND_URL: "https://app.example.test",
                CORS_ORIGINS: "https://preview.example.test",
                NODE_ENV: "production",
            }),
            null,
        );
    });
    it("rejects unknown fields and ratings outside the pulse range", () => {
        assert.equal(pulseSchema.safeParse({ ...pulseAnswers, note: "extra" }).success, false);
        assert.equal(pulseSchema.safeParse({ ...pulseAnswers, mood: 6 }).success, false);
        const incomplete = { ...pulseAnswers };
        delete incomplete.support;
        assert.equal(pulseSchema.safeParse(incomplete).success, false);
        assert.equal(pulseSchema.safeParse(pulseAnswers).success, true);
    });
    it("preserves email casing and enforces password length limits", () => {
        const result = signupSchema.safeParse({ name: "Alex Morgan", email: "ALEX@example.test", password: "strong-pass-123" });
        assert.equal(result.success, true);
        if (result.success)
            assert.equal(result.data.email, "ALEX@example.test");
        const signin = signinSchema.safeParse({ email: "ALEX@example.test", password: "strong-pass-123" });
        assert.equal(signin.success, true);
        if (signin.success)
            assert.equal(signin.data.email, "ALEX@example.test");
        assert.equal(signupSchema.safeParse({ name: "Alex", email: "alex@example.test", password: "x" }).success, false);
    });
    it("accepts optional organization details when creating a business account", () => {
        const credentials = {
            name: "Alex Morgan",
            email: "alex@acme.example",
            password: "strong-pass-123",
            accountType: "business",
        };
        assert.equal(signupSchema.safeParse(credentials).success, true);
        assert.equal(signupSchema.safeParse({
            ...credentials,
            email: "owner@yahoo.com",
        }).success, true);
        assert.equal(signupSchema.safeParse({
            ...credentials,
            organizationName: "Acme",
            organizationSize: "11-50",
            industry: "Technology",
        }).success, true);
    });
    it("uses a stable UTC Monday as the pulse week boundary", () => {
        const result = weekStart(new Date("2026-10-29T16:30:00.000Z"));
        assert.equal(result.toISOString(), "2026-10-26T00:00:00.000Z");
    });
    it("maps calendar report periods onto pulse week starts so today includes the current week", () => {
        const currentWeek = weekStart();
        const today = pulseWeekRange("today");
        assert.equal(today.start.toISOString(), currentWeek.toISOString());
        assert.equal(today.end.toISOString(), currentWeek.toISOString());
    });
    it("calculates a weighted, participation-aware burnout score and severity", () => {
        const low = calculateBurnoutScore({ stress: 1, workload: 1, mood: 5, participation: 1 });
        assert.equal(low.score, 0);
        assert.equal(low.severity, "low");
        const high = calculateBurnoutScore({
            stress: 5,
            workload: 5,
            mood: 1,
            participation: 0.2,
            previousStress: 2,
            previousWorkload: 2,
            previousMood: 4,
            previousParticipation: 0.9,
        });
        assert.ok(high.score >= 65);
        assert.equal(high.severity, "high");
        assert.equal(high.components.participation, 80);
        assert.ok(high.components.weekOverWeekIncrease > 0);
    });
    it("scores all seven required answers and reverses positive wellbeing factors", () => {
        const lowRisk = calculateResponseBurnoutScore({
            mood: 5, stress: 1, workload: 1, exhaustion: 1, recovery: 5, control: 5, support: 5,
        });
        const highRisk = calculateResponseBurnoutScore({
            mood: 1, stress: 5, workload: 5, exhaustion: 5, recovery: 1, control: 1, support: 1,
        });
        assert.equal(lowRisk.score, 0);
        assert.equal(lowRisk.severity, "low");
        assert.deepEqual(Object.values(lowRisk.components), [0, 0, 0, 0, 0, 0, 0]);
        assert.equal(highRisk.score, 100);
        assert.equal(highRisk.severity, "high");
        assert.deepEqual(Object.values(highRisk.components), [100, 100, 100, 100, 100, 100, 100]);
    });
    it("includes aggregated operational workload without overriding employee pulse input", () => {
        const reported = calculateBurnoutScore({ stress: 2, workload: 2, mood: 4, participation: 0.8 });
        const overloaded = calculateBurnoutScore({
            stress: 2,
            workload: 2,
            mood: 4,
            participation: 0.8,
            operationalWorkload: 100,
        });
        assert.ok(overloaded.score > reported.score);
        assert.equal(overloaded.components.operationalWorkload, 100);
    });
});

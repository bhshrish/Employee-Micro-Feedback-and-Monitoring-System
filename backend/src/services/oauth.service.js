"use strict";
const { createHash, createPublicKey, randomBytes, timingSafeEqual } = require("node:crypto");
const jwt = require("jsonwebtoken");
const { getConfig } = require("../config/env");
const { OAuthState } = require("../models/OAuthState");
const { AppError } = require("../utils/errors");
const auth = require("./auth.service");

const providerConfig = {
    google: {
        authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenEndpoint: "https://oauth2.googleapis.com/token",
        jwksEndpoint: "https://www.googleapis.com/oauth2/v3/certs",
        issuer: ["https://accounts.google.com", "accounts.google.com"],
    },
};
const jwksCache = new Map();
const stateLifetimeMs = 10 * 60 * 1000;
const localDevelopmentOrigins = ["http://localhost:3000", "http://127.0.0.1:3000"];

function allowedReturnOrigins(config = getConfig()) {
    const configured = [config.FRONTEND_URL, ...(config.CORS_ORIGINS || "").split(",")];
    // Outside production, keep the usual local frontend reachable even when the
    // origin list only mentions a deployed site.
    if (config.NODE_ENV !== "production")
        configured.push(...localDevelopmentOrigins);
    const origins = new Set();
    for (const value of configured) {
        if (typeof value !== "string" || !value.trim())
            continue;
        try {
            origins.add(new URL(value.trim()).origin);
        }
        catch {
            // Ignore malformed allowlist entries.
        }
    }
    return origins;
}

function resolveReturnOrigin(candidate, config = getConfig()) {
    if (typeof candidate !== "string" || !candidate || candidate.length > 2048)
        return null;
    try {
        const origin = new URL(candidate).origin;
        return allowedReturnOrigins(config).has(origin) ? origin : null;
    }
    catch {
        return null;
    }
}

function providerSettings(provider, config = getConfig()) {
    if (provider === "google") {
        const trimOrUndefined = (value) => typeof value === "string" && value.trim() ? value.trim() : undefined;
        const clientId = trimOrUndefined(config.GOOGLE_OAUTH_CLIENT_ID);
        const clientSecret = trimOrUndefined(config.GOOGLE_OAUTH_CLIENT_SECRET);
        const redirectUri = trimOrUndefined(config.GOOGLE_OAUTH_REDIRECT_URI);
        if (!clientId || !clientSecret || !redirectUri)
            throw new AppError(503, "Google sign-in is not configured.", "OAUTH_NOT_CONFIGURED");
        validateRedirectUri(provider, redirectUri, config.NODE_ENV);
        return { ...providerConfig.google, clientId, clientSecret, redirectUri };
    }
    throw new AppError(404, "Sign-in provider not found.", "OAUTH_PROVIDER_NOT_FOUND");
}

function validateRedirectUri(provider, redirectUri, nodeEnv) {
    let url;
    try {
        url = new URL(redirectUri);
    }
    catch {
        throw new AppError(503, `${provider} sign-in callback URL is invalid.`, "OAUTH_NOT_CONFIGURED");
    }
    const hostname = url.hostname.toLowerCase();
    const usesLocalDevelopmentUrl = nodeEnv !== "production" &&
        url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(hostname);
    if (url.pathname !== `/api/v1/auth/oauth/${provider}/callback` ||
        url.username || url.password || url.search || url.hash ||
        (url.protocol !== "https:" && !usesLocalDevelopmentUrl)) {
        throw new AppError(503, `${provider} sign-in callback URL is invalid.`, "OAUTH_NOT_CONFIGURED");
    }
}

function sha256(value) {
    return createHash("sha256").update(value).digest("base64url");
}

function hashState(value) {
    return createHash("sha256").update(value).digest("hex");
}

async function createAuthorizationUrl(provider, accountType = "individual", returnOrigin = null) {
    const settings = providerSettings(provider);
    const state = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const codeVerifier = randomBytes(48).toString("base64url");
    await OAuthState.create({
        stateHash: hashState(state),
        provider,
        nonce,
        codeVerifier,
        accountType: accountType === "business" ? "business" : "individual",
        returnOrigin: resolveReturnOrigin(returnOrigin),
        expiresAt: new Date(Date.now() + stateLifetimeMs),
    });

    const url = new URL(settings.authorizationEndpoint);
    url.searchParams.set("client_id", settings.clientId);
    url.searchParams.set("redirect_uri", settings.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", sha256(codeVerifier));
    url.searchParams.set("code_challenge_method", "S256");
    return { authorizationUrl: url.toString(), state };
}

async function fetchJson(url, options) {
    let response;
    try {
        response = await fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
    } catch {
        throw new AppError(502, "The sign-in provider could not be reached. Please try again.", "OAUTH_PROVIDER_UNAVAILABLE");
    }
    if (!response.ok)
        throw new AppError(401, "The sign-in provider rejected the request.", "OAUTH_PROVIDER_REJECTED");
    return response.json();
}

async function getSigningKey(settings, kid) {
    const cacheKey = settings.jwksEndpoint;
    let cached = jwksCache.get(cacheKey);
    if (!cached || cached.expiresAt <= Date.now()) {
        const body = await fetchJson(settings.jwksEndpoint);
        if (!Array.isArray(body.keys))
            throw new AppError(502, "The sign-in provider returned invalid signing keys.", "OAUTH_INVALID_KEYS");
        cached = { keys: body.keys, expiresAt: Date.now() + 60 * 60 * 1000 };
        jwksCache.set(cacheKey, cached);
    }
    let key = cached.keys.find((candidate) => candidate.kid === kid && candidate.kty === "RSA");
    if (!key) {
        jwksCache.delete(cacheKey);
        const body = await fetchJson(settings.jwksEndpoint);
        if (!Array.isArray(body.keys))
            throw new AppError(502, "The sign-in provider returned invalid signing keys.", "OAUTH_INVALID_KEYS");
        key = body.keys.find((candidate) => candidate.kid === kid && candidate.kty === "RSA");
        jwksCache.set(cacheKey, { keys: body.keys, expiresAt: Date.now() + 60 * 60 * 1000 });
    }
    if (!key)
        throw new AppError(401, "The sign-in token could not be verified.", "OAUTH_INVALID_TOKEN");
    return createPublicKey({ key, format: "jwk" });
}

async function verifiedClaims(settings, idToken, expectedNonce) {
    if (typeof idToken !== "string" || idToken.length > 16_384)
        throw new AppError(401, "The sign-in token is invalid.", "OAUTH_INVALID_TOKEN");
    const header = jwt.decode(idToken, { complete: true })?.header;
    if (!header || header.alg !== "RS256" || typeof header.kid !== "string")
        throw new AppError(401, "The sign-in token is invalid.", "OAUTH_INVALID_TOKEN");
    const key = await getSigningKey(settings, header.kid);
    let claims;
    try {
        claims = jwt.verify(idToken, key, {
            algorithms: ["RS256"],
            audience: settings.clientId,
            issuer: settings.issuer,
            clockTolerance: 5,
        });
    } catch {
        throw new AppError(401, "The sign-in token could not be verified.", "OAUTH_INVALID_TOKEN");
    }
    const nonce = typeof claims === "object" && claims !== null ? claims.nonce : undefined;
    const nonceMatches = typeof nonce === "string" &&
        Buffer.byteLength(nonce) === Buffer.byteLength(expectedNonce) &&
        timingSafeEqual(Buffer.from(nonce), Buffer.from(expectedNonce));
    if (!nonceMatches || typeof claims !== "object" || claims === null ||
        typeof claims.sub !== "string" || claims.sub.length > 255) {
        throw new AppError(401, "The sign-in token could not be verified.", "OAUTH_INVALID_TOKEN");
    }
    if (typeof claims.email !== "string" ||
        !(claims.email_verified === true || claims.email_verified === "true")) {
        throw new AppError(401, "The provider did not return a verified email address.", "OAUTH_EMAIL_UNVERIFIED");
    }
    return claims;
}

async function exchangeCode(provider, settings, code, codeVerifier) {
    const params = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: settings.redirectUri,
        client_id: settings.clientId,
        code_verifier: codeVerifier,
    });
    params.set("client_secret", settings.clientSecret);

    const tokens = await fetchJson(settings.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params,
    });
    return tokens.id_token;
}

async function completeAuthorization(provider, { state, code, error: providerError }) {
    if (typeof state !== "string" || state.length > 128)
        throw new AppError(400, "The sign-in request expired. Please try again.", "OAUTH_STATE_INVALID");
    const oauthState = await OAuthState.findOneAndDelete({
        stateHash: hashState(state),
        provider,
        expiresAt: { $gt: new Date() },
    });
    if (!oauthState)
        throw new AppError(400, "The sign-in request expired. Please try again.", "OAUTH_STATE_INVALID");
    try {
        if (providerError)
            throw new AppError(401, "Sign-in was canceled.", "OAUTH_CANCELLED");
        if (typeof code !== "string" || code.length > 4096)
            throw new AppError(400, "The sign-in provider returned an invalid response.", "OAUTH_CODE_INVALID");

        const settings = providerSettings(provider);
        const idToken = await exchangeCode(provider, settings, code, oauthState.codeVerifier);
        const claims = await verifiedClaims(settings, idToken, oauthState.nonce);
        const session = await auth.signinWithOAuth({
            provider,
            subject: claims.sub,
            email: claims.email,
            emailVerified: claims.email_verified === true || claims.email_verified === "true",
            name: claims.name,
            accountType: oauthState.accountType,
        });
        return { ...session, returnOrigin: oauthState.returnOrigin || null };
    }
    catch (error) {
        // Keep the initiating frontend origin available even when sign-in fails,
        // so the error is shown on the site the person started from.
        if (error && typeof error === "object" && oauthState.returnOrigin && !error.returnOrigin)
            error.returnOrigin = oauthState.returnOrigin;
        throw error;
    }
}

module.exports = { createAuthorizationUrl, completeAuthorization, providerSettings, resolveReturnOrigin };

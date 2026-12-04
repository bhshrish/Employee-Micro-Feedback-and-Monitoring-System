"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { requestPasswordReset, resetPassword } from "@/lib/api";
import { Logo } from "./Logo";
import { Icon } from "./Icon";
import { FieldError } from "./UI";
export function PasswordRecoveryForm({ mode }) {
    const resetting = mode === "reset";
    const [email, setEmail] = useState("");
    const [token, setToken] = useState("");
    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    useEffect(() => {
        if (!resetting)
            return;
        const timeout = window.setTimeout(() => {
            setToken(new URLSearchParams(window.location.search).get("token") || "");
        }, 0);
        return () => window.clearTimeout(timeout);
    }, [resetting]);
    const submit = async (event) => {
        event.preventDefault();
        setError("");
        setMessage("");
        const normalizedEmail = email.trim();
        if (!resetting) {
            if (!normalizedEmail) {
                setError("Enter your work email.");
                return;
            }
            if (normalizedEmail.length > 254 || !/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
                setError("Enter a valid email address.");
                return;
            }
        }
        if (resetting && !token) {
            setError("This reset link is invalid. Request a new password reset email.");
            return;
        }
        if (resetting && password !== confirmPassword) {
            setError("The passwords do not match.");
            return;
        }
        setLoading(true);
        try {
            if (resetting) {
                await resetPassword({ token, password });
                setMessage("Your password has been reset. You can now sign in with your new password.");
            }
            else {
                const result = await requestPasswordReset(normalizedEmail);
                setMessage(typeof result?.message === "string"
                    ? result.message
                    : "If an account exists for this email, a password reset link has been sent.");
            }
        }
        catch (cause) {
            if (!resetting && cause instanceof Error && "code" in cause && cause.code === "VALIDATION_ERROR") {
                setError("Enter a valid email address.");
            }
            else {
                setError(cause instanceof Error ? cause.message : "Please try again.");
            }
        }
        finally {
            setLoading(false);
        }
    };
    return <main className="password-recovery-page">
        <Logo className="password-recovery-logo" />
        <div className="password-recovery-card">
            <Link href="/login" className="password-recovery-back"><Icon name="back" size={18}/>Back to sign in</Link>
            <h1>
                {resetting
                    ? <>Choose a new <strong>Password</strong></>
                    : <>Reset your <strong>Password</strong></>}
            </h1>
            <p className="password-recovery-intro">{resetting
                ? "Create a new password to secure your CalmWork account."
                : "Enter your work email and we'll send a link to reset your password."}</p>
            {!message && <form onSubmit={submit} noValidate>
                {!resetting
                ? <label>Enter your email
                    <div className="password-recovery-input">
                        <input type="email" name="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" autoCapitalize="none" required/>
                        <button type="submit" disabled={loading} aria-label="Send reset link"><Icon name="arrow" size={22}/></button>
                    </div>
                </label>
                : <>
                        <label>New password
                            <div className="password-recovery-input">
                                <input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={128} required/>
                                <button type="button" className="password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>
                                    <Icon name={showPassword ? "eyeOff" : "eye"} size={20}/>
                                </button>
                            </div>
                        </label>
                        <label>Confirm new password
                            <div className="password-recovery-input">
                                <input type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} maxLength={128} required/>
                                <button type="button" className="password-toggle" aria-label={showConfirmPassword ? "Hide password" : "Show password"} aria-pressed={showConfirmPassword} onClick={() => setShowConfirmPassword((visible) => !visible)}>
                                    <Icon name={showConfirmPassword ? "eyeOff" : "eye"} size={20}/>
                                </button>
                            </div>
                        </label>
                    </>}
                <FieldError>{error}</FieldError>
                {resetting && <button className="button button-full password-recovery-submit" disabled={loading}>{loading
                    ? <><span className="spinner"/>Please wait…</>
                    : <>Reset password<Icon name="arrow"/></>}</button>}
            </form>}
            {message && <p className="password-recovery-message" role="status">{message}</p>}
            {error && message && <FieldError>{error}</FieldError>}
        </div>
    </main>;
}

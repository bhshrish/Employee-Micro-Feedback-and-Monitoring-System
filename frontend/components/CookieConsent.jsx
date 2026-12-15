"use client";
import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";
import { Icon } from "./Icon";

const STORAGE_KEY = "calmwork:cookie-consent";
const CHANGE_EVENT = "calmwork:cookie-consent-changed";

function hasConsent() {
    try {
        return localStorage.getItem(STORAGE_KEY) !== null;
    }
    catch {
        return false;
    }
}

function subscribe(onChange) {
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
        window.removeEventListener(CHANGE_EVENT, onChange);
        window.removeEventListener("storage", onChange);
    };
}

export function openCookiePreferences() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    }
    catch {
        // The notice still opens even when storage is unavailable.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function CookieConsent() {
    // The server renders nothing; the client snapshot shows the notice until consent is stored.
    const visible = useSyncExternalStore(subscribe, () => !hasConsent(), () => false);

    const accept = useCallback(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                choice: "accepted",
                acceptedAt: new Date().toISOString(),
            }));
        }
        catch {
            // The notice can still be dismissed when storage is blocked.
        }
        window.dispatchEvent(new Event(CHANGE_EVENT));
    }, []);

    if (!visible)
        return null;

    return <aside className="cookie-consent" aria-label="Cookie notice">
        <div className="cookie-consent-copy">
            <Icon name="shield" size={22}/>
            <p>
                <strong>Cookies keep you signed in.</strong> CalmWork uses essential cookies and browser storage for
                authentication and preferences. We do not use advertising or cross-site tracking cookies.{" "}
                <Link href="/privacy">Privacy Policy</Link>
            </p>
        </div>
        <div className="cookie-consent-actions">
            <button type="button" className="button button-small" onClick={accept}>Accept</button>
        </div>
    </aside>;
}

"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getPulseStatus } from "@/lib/api";
import { AppShell } from "./AppShell";
import { Icon } from "./Icon";
import { FieldError, Skeleton } from "./UI";

function BurnoutContent() {
    const [status, setStatus] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        const timeout = window.setTimeout(() => {
            getPulseStatus().then((result) => {
                if (active)
                    setStatus(result);
            }).catch((cause) => {
                if (active)
                    setError(cause instanceof Error ? cause.message : "Could not load your private wellbeing signal.");
            });
        }, 0);
        return () => {
            active = false;
            window.clearTimeout(timeout);
        };
    }, []);

    const metrics = status?.burnoutMetrics;
    const severity = metrics?.severity === "high" ? "Elevated" : metrics?.severity === "medium" ? "Worth noticing" : "Steady";

    return <div className="burnout-page">
        <header className="app-page-heading">
            <div>
                <p className="section-label">Burnout</p>
                <h1>Notice the pattern, early.</h1>
                <p>Your private trend can help you spot sustained pressure before it becomes your normal.</p>
            </div>
            <Link href="/check-in" className="button button-small">Weekly check-in <Icon name="arrow" size={17}/></Link>
        </header>
        {error && <FieldError>{error}</FieldError>}
        {!status && !error ? <Skeleton lines={5}/> : status && <>
            <section className="kpi-grid burnout-kpis" aria-label="Private burnout summary">
                <article className="kpi-card"><div className="kpi-label"><Icon name="pulse" size={20}/><span>Current score</span></div><strong>{metrics ? `${metrics.score}/100` : "—"}</strong><p>{metrics ? severity : "Complete a check-in to begin your private trend"}</p></article>
                <article className="kpi-card"><div className="kpi-label"><Icon name="calendar" size={20}/><span>This week</span></div><strong>{status.submittedThisWeek ? "1" : "0"}</strong><p>{status.submittedThisWeek ? "Check-in submitted" : "No check-in yet"}</p></article>
                <article className="kpi-card"><div className="kpi-label"><Icon name="shield" size={20}/><span>Visibility</span></div><strong>Private</strong><p>Your individual answers are only visible to you.</p></article>
            </section>
            <section className="data-card burnout-private-card">
                <div className="card-heading"><div><p className="section-label">Your private signal</p><h2>{metrics ? severity : "No check-ins yet"}</h2></div><Icon name="shield" size={24}/></div>
                {metrics ? <>
                    <div className="burnout-score-track" role="meter" aria-label="Private burnout signal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={metrics.score}><span style={{ width: `${metrics.score}%` }}/></div>
                    <p>Your result is a reflection aid based on your answers, not a medical assessment. Your business receives only team aggregates when enough people respond.</p>
                </> : <p>Complete your first weekly check-in to start your private trend. Your employer cannot see your individual response.</p>}
                <Link href="/check-in" className="my-day-inline-link">{status.submittedThisWeek ? "Review this week’s check-in" : "Complete a check-in"} <Icon name="arrow" size={16}/></Link>
            </section>
        </>}
    </div>;
}

export function PersonalBurnout() {
    return <AppShell><BurnoutContent/></AppShell>;
}

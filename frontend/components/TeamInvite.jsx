"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSubscription } from "@/lib/subscription";
import { getWorkspaceTeams, inviteWorkspaceMembers } from "@/lib/api";
import { AppShell } from "./AppShell";
import { Icon } from "./Icon";

function TeamInviteContent() {
    const { user } = useSubscription();
    const [teams, setTeams] = useState([]);
    const [teamId, setTeamId] = useState("");
    const [emails, setEmails] = useState([""]);
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const [loadError, setLoadError] = useState("");
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);

    useEffect(() => {
        let active = true;
        getWorkspaceTeams().then(({ teams: availableTeams }) => {
            if (!active)
                return;
            setTeams(availableTeams);
            setTeamId(availableTeams[0]?._id || "");
        }).catch((cause) => {
            if (active)
                setLoadError(cause instanceof Error ? cause.message : "Could not load your teams.");
        }).finally(() => {
            if (active)
                setLoading(false);
        });
        return () => { active = false; };
    }, []);

    const setEmail = (index, value) => {
        setEmails((current) => current.map((email, emailIndex) => emailIndex === index ? value : email));
        setResult(null);
    };

    const sendInvites = async (event) => {
        event.preventDefault();
        const recipients = emails.map((email) => email.trim().toLowerCase()).filter(Boolean);
        if (!recipients.length) {
            setError("Enter at least one employee email address.");
            return;
        }
        if (recipients.some((email) => !/^\S+@\S+\.\S+$/.test(email))) {
            setError("Check that every email address is valid.");
            return;
        }
        if (new Set(recipients).size !== recipients.length) {
            setError("Each employee email can only be listed once.");
            return;
        }
        if (!teamId) {
            setError("Choose a team before sending invitations.");
            return;
        }
        setSending(true);
        setError("");
        setResult(null);
        try {
            const response = await inviteWorkspaceMembers(recipients, teamId);
            setResult(response);
            const failedEmails = response.failed.map((invite) => invite.email);
            setEmails(failedEmails.length ? failedEmails : [""]);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not send invitations.");
        } finally {
            setSending(false);
        }
    };

    if (user?.role !== "business") {
        return <AppShell><section className="team-invite-page"><div className="team-invite-card"><h1>Business account required</h1><p>Only Business accounts can invite employees to a team.</p></div></section></AppShell>;
    }

    return <AppShell>
        <section className="team-invite-page">
            <header className="page-header">
                <div>
                    <p className="section-label">Workspace</p>
                    <h1>Invite your team</h1>
                    <p>Invite up to five employees at a time. Each person will receive a unique six-digit code by email.</p>
                </div>
            </header>
            <div className="team-invite-card">
                <h2>Send employee invitations</h2>
                <p>Employees will use the code sent to their email to create an account and join the selected team. Codes expire after seven days.</p>
                {loading ? <p role="status">Loading your teams…</p> : loadError
                    ? <p className="form-note error" role="alert">{loadError}</p>
                    : teams.length === 0
                    ? <p>You need to create a team before you can invite employees. Visit <Link href="/people">People &amp; teams</Link> to create one.</p>
                    : <form onSubmit={sendInvites} noValidate>
                        <label>Team
                            <select value={teamId} onChange={(event) => setTeamId(event.target.value)} required>
                                {teams.map((team) => <option key={team._id} value={team._id}>{team.name}</option>)}
                            </select>
                        </label>
                        <div className="team-invite-emails">
                            {emails.map((email, index) => <label key={index}>
                                Employee email {index + 1}
                                <span className="team-invite-email-row">
                                    <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(index, event.target.value)} placeholder="employee@company.com"/>
                                    {emails.length > 1 && <button className="team-invite-remove" type="button" aria-label={`Remove employee ${index + 1}`} onClick={() => setEmails((current) => current.filter((_, emailIndex) => emailIndex !== index))}><Icon name="close" size={18}/></button>}
                                </span>
                            </label>)}
                        </div>
                        {emails.length < 5 && <button type="button" className="button button-outline" onClick={() => setEmails((current) => [...current, ""])}>Add another employee</button>}
                        {error && <p className="form-note error" role="alert">{error}</p>}
                        <button className="button" type="submit" disabled={sending || loading}>
                            {sending ? "Sending invitations…" : <> <Icon name="mail" size={18}/> Send invitations</>}
                        </button>
                    </form>}
                {result && <section className="team-invite-result" aria-live="polite">
                    <h3>Invitation results</h3>
                    <p>{result.sent.length ? `Code email sent to: ${result.sent.join(", ")}` : "No invitation emails were sent."}</p>
                    {result.failed.map((invite) => <p key={invite.email}><strong>{invite.email}:</strong> {invite.message}</p>)}
                </section>}
            </div>
        </section>
    </AppShell>;
}

export function TeamInvite() {
    return <TeamInviteContent />;
}

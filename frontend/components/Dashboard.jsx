"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createToolPlanner, getDashboardData, getPulseStatus, getToolCalendar, getToolPlanner, updateToolPlanner } from "@/lib/api";
import { useSubscription } from "@/lib/subscription";
import { AppShell } from "./AppShell";
import { Icon } from "./Icon";
import { FieldError, Skeleton } from "./UI";

function formatProductiveTime(hours) {
    const minutes = Math.round(hours * 60);
    if (minutes < 60)
        return `${minutes}m`;
    const wholeHours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return remainingMinutes ? `${wholeHours}h ${remainingMinutes}m` : `${wholeHours}h`;
}

function formatEventDate(value) {
    return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function DashboardContent() {
    const { user } = useSubscription();
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [taskTitle, setTaskTitle] = useState("");
    const [savingTask, setSavingTask] = useState(false);
    const [updatingTaskId, setUpdatingTaskId] = useState("");
    const today = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());
    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const firstName = user?.name.trim().split(/\s+/)[0] || "there";

    const loadData = useCallback(async () => {
        const [activity, tasks, events, pulse] = await Promise.all([
            getDashboardData("Today"),
            getToolPlanner(),
            getToolCalendar(),
            getPulseStatus(),
        ]);
        setData({ activity, tasks, events, pulse, loadedAt: Date.now() });
        setError("");
    }, []);

    useEffect(() => {
        let active = true;
        const timeout = window.setTimeout(() => {
            loadData().catch((cause) => {
                if (active)
                    setError(cause instanceof Error ? cause.message : "Could not load your day.");
            }).finally(() => {
                if (active)
                    setLoading(false);
            });
        }, 0);
        return () => {
            active = false;
            window.clearTimeout(timeout);
        };
    }, [loadData]);

    const openTasks = useMemo(() => (data?.tasks ?? []).filter((task) => task.status === "open"), [data]);
    const upcomingEvents = useMemo(() => (data?.events ?? [])
        .filter((event) => new Date(event.startsAt).getTime() >= (data?.loadedAt ?? 0))
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
        .slice(0, 3), [data]);
    const wellbeing = data?.pulse?.submittedThisWeek
        ? (5 - Number(data.pulse.burnoutMetrics?.score ?? 50) / 25).toFixed(1)
        : "Not yet";

    const addTask = async (event) => {
        event.preventDefault();
        const title = taskTitle.trim();
        if (!title)
            return;
        setSavingTask(true);
        setError("");
        try {
            const task = await createToolPlanner({ title, estimatedMinutes: 30 });
            setData((current) => current ? { ...current, tasks: [task, ...current.tasks] } : current);
            setTaskTitle("");
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not add your task.");
        } finally {
            setSavingTask(false);
        }
    };

    const completeTask = async (task) => {
        setUpdatingTaskId(task._id);
        setError("");
        try {
            await updateToolPlanner(task._id, { status: "completed" });
            setData((current) => current ? {
                ...current,
                tasks: current.tasks.map((item) => item._id === task._id ? { ...item, status: "completed" } : item),
            } : current);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not update your task.");
        } finally {
            setUpdatingTaskId("");
        }
    };

    return <div className="dashboard-page my-day-page">
        <div className="app-page-heading">
            <div>
                <p className="section-label">My day</p>
                <h1>{greeting}, {firstName}.</h1>
                <p>A simple view of what needs your attention and how work has been feeling.</p>
            </div>
            <div className="my-day-actions">
                {user?.role === "business" && <Link className="button button-outline button-small" href="/people">People & teams</Link>}
                <Link className="button button-small" href="/check-in">Weekly check-in <Icon name="arrow" size={17}/></Link>
            </div>
        </div>
        <p className="my-day-date">{today}</p>
        {error && <FieldError>{error}</FieldError>}
        {loading ? <div className="my-day-skeleton"><Skeleton lines={4}/><Skeleton lines={4}/><Skeleton lines={3}/></div> : data && <>
            <section className="kpi-grid my-day-kpis" aria-label="Today's summary">
                <article className="kpi-card"><div className="kpi-label"><Icon name="shield" size={20}/><span>Latest wellbeing score</span></div><strong>{wellbeing}</strong><p>{data.pulse.submittedThisWeek ? "Your private check-in" : "Complete your first check-in"}</p></article>
                <article className="kpi-card"><div className="kpi-label"><Icon name="clock" size={20}/><span>Productive time today</span></div><strong>{formatProductiveTime(data.activity.productiveHours)}</strong><p>{data.activity.sessions ? "Based on your recorded sessions" : "No activity summary recorded"}</p></article>
                <article className="kpi-card"><div className="kpi-label"><Icon name="check" size={20}/><span>Open tasks</span></div><strong>{openTasks.length}</strong><p>{data.tasks.filter((task) => task.status === "completed").length} completed</p></article>
            </section>
            <div className="my-day-grid">
                <section className="data-card my-day-tasks">
                    <div className="card-heading">
                        <div><h2>Today’s tasks</h2><p>Keep your next steps in view.</p></div>
                        <Link className="text-link" href="/planner">Open planner <Icon name="arrow" size={16}/></Link>
                    </div>
                    <form className="my-day-quick-add" onSubmit={addTask}>
                        <label className="visually-hidden" htmlFor="my-day-task">Add a task</label>
                        <input id="my-day-task" value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} maxLength={160} placeholder="What needs doing?"/>
                        <button className="quick-add-button" disabled={savingTask || !taskTitle.trim()} aria-label="Add task"><Icon name="plus" size={21}/></button>
                    </form>
                    {openTasks.length ? <ul className="my-day-task-list">{openTasks.slice(0, 5).map((task) => <li key={task._id}>
                        <button type="button" className="task-complete-button" disabled={updatingTaskId === task._id} onClick={() => void completeTask(task)} aria-label={`Complete ${task.title}`}><Icon name="check" size={17}/></button>
                        <span>{task.title}</span>
                        {task.estimatedMinutes > 0 && <small>{task.estimatedMinutes} min</small>}
                    </li>)}</ul> : <div className="my-day-empty"><strong>Your list is clear</strong><p>Add a task above, or enjoy having nothing outstanding.</p></div>}
                </section>
                <section className="data-card my-day-calendar">
                    <div className="card-heading"><h2><Icon name="calendar" size={21}/>Coming up</h2><Link className="text-link" href="/calendar">Open calendar <Icon name="arrow" size={16}/></Link></div>
                    {upcomingEvents.length ? <ul className="my-day-event-list">{upcomingEvents.map((event) => <li key={event._id}>
                        <span className="event-mark"><Icon name={event.kind === "meeting" ? "users" : "bell"} size={18}/></span>
                        <span><strong>{event.title}</strong><small>{formatEventDate(event.startsAt)}</small></span>
                    </li>)}</ul> : <div className="my-day-empty"><strong>Nothing scheduled</strong><p>Add reminders and focus time in Calendar.</p></div>}
                    <Link href="/calendar" className="my-day-inline-link">Open calendar <Icon name="arrow" size={16}/></Link>
                </section>
            </div>
            <section className="my-day-checkin-callout">
                <div><Icon name="pulse" size={23}/><span><strong>Two minutes for yourself</strong><small>Your personal answers stay private. Team results are anonymized.</small></span></div>
                <Link href="/check-in" className="button button-light button-small">{data.pulse.submittedThisWeek ? "View this week’s check-in" : "Take this week’s check-in"}</Link>
            </section>
        </>}
    </div>;
}

export function Dashboard() {
    return <AppShell><DashboardContent /></AppShell>;
}

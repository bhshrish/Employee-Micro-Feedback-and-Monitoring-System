import Link from "next/link";
import { MarketingNavbar, MarketingFooter } from "@/components/Marketing";
import { Icon } from "@/components/Icon";
export const metadata = { title: "About" };
export default function AboutPage() {
    return <>
        <MarketingNavbar />
        <main className="page-main">
            <section className="page-hero">
                <p className="section-label">About CalmWork</p>
                <h1>Technology should<br />help work feel<br /><em>more human.</em></h1>
                <p>CalmWork is a workplace wellbeing product built around a simple belief: useful insights require trust, context, and clear privacy boundaries.</p>
            </section>
            <section className="section about-story">
                <div>
                    <p className="section-label">Why we built CalmWork</p>
                    <h2>Work is better when people can speak up—and feel safe doing it.</h2>
                </div>
                <div>
                    <p>It can be difficult to spot when workload or stress is becoming unsustainable. At the same time, tools that watch people at work can undermine the trust that honest feedback depends on.</p>
                    <p>CalmWork takes a different approach: give people practical ways to organize their work and a voluntary way to share how work feels, then help teams learn from patterns without turning personal check-ins into individual performance scores.</p>
                </div>
            </section>
            <section className="section about-grid">
                <article>
                    <span>01</span>
                    <h2>Useful tools for everyday work</h2>
                    <p>Planning, task, calendar, and reminder tools help people structure their day and keep priorities visible. They are there to support work—not to watch it.</p>
                </article>
                <article>
                    <span>02</span>
                    <h2>Feedback by choice</h2>
                    <p>Employees can use a short check-in to reflect on mood, stress, and workload. Sharing is voluntary, and personal wellbeing responses stay private.</p>
                </article>
                <article>
                    <span>03</span>
                    <h2>Team-level insight</h2>
                    <p>Business reports focus on aggregated check-in patterns. Small groups are suppressed, so reports are designed to show themes rather than identify individual responses.</p>
                </article>
            </section>
            <section className="section about-boundaries">
                <p className="section-label">Our commitment</p>
                <h2>Clear boundaries are part of the product.</h2>
                <div>
                    <p>CalmWork does not record screens, keystrokes, or typed text. Managers do not get individual wellbeing answers or a score that ranks one employee against another.</p>
                    <p>We want teams to have a useful starting point for conversation—not a substitute for listening, context, or professional support. CalmWork is a workplace tool, not a medical product.</p>
                </div>
            </section>
            <section className="cta-strip">
                <div>
                    <p>One small check-in can make a difference.</p>
                    <h2>Build a healthier work rhythm.</h2>
                </div>
                <Link href="/login?mode=signup" className="button button-light">Create account <Icon name="arrow"/></Link>
            </section>
        </main>
        <MarketingFooter />
    </>;
}

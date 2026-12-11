import Link from "next/link";
import { MarketingNavbar, MarketingFooter } from "@/components/Marketing";
import { Icon } from "@/components/Icon";
export const metadata = {
    title: "About",
    description: "CalmWork brings personal planning tools and voluntary wellbeing check-ins together in one private workspace — useful signals for teams, without watching people work.",
};

const principles = [
    {
        number: "04",
        title: "Privacy by design, not by policy",
        text: "Our privacy boundaries are built into how the product works, not hidden in a policy page. CalmWork does not record screens, keystrokes, or typed text, and wellbeing check-ins collect short ratings — mood, stress, and workload — without open comments attached to them.",
    },
    {
        number: "05",
        title: "Patterns, not people",
        text: "Workplace insight should describe themes, not single out individuals. Reports aggregate check-in patterns, groups below the workspace privacy minimum are suppressed, and managers do not get a score that ranks one employee against another.",
    },
    {
        number: "06",
        title: "Tools people control themselves",
        text: "Planning, calendar, reminder, and attendance tools hold what the account holder enters, and work sessions start when a person starts them. CalmWork is there to support how people organize their own day — participation stays voluntary and visible.",
    },
];

const neverList = [
    ["No activity surveillance", "We do not record screens, keystrokes, or typed text to monitor work."],
    ["No individual wellbeing scores for managers", "Personal check-in answers are not handed over for ranking or performance decisions."],
    ["No medical claims", "CalmWork is a workplace tool, not a diagnostic or medical product."],
    ["No substitute for listening", "A dashboard is a starting point for conversation, never a replacement for it."],
];

const alwaysList = [
    ["Voluntary check-ins", "People choose whether and how to share how work feels."],
    ["Aggregated, privacy-safe reports", "Small groups are suppressed so reports show themes rather than identify responses."],
    ["Clear, free reporting", "PDF and CSV reports are free to generate and download."],
    ["Honest limits", "We are explicit about what CalmWork can and cannot see, and what it should never be used for."],
];

export default function AboutPage() {
    return <>
        <MarketingNavbar />
        <main className="page-main">
            <section className="page-hero">
                <p className="section-label">About CalmWork</p>
                <h1>Technology should<br />help work feel<br /><em>more human.</em></h1>
                <p>CalmWork is a workplace wellbeing product built around a simple belief: useful insights require trust, context, and clear privacy boundaries. It brings personal planning tools and voluntary wellbeing check-ins together in one workspace — so people can organize their day, and teams can hear how work feels, without anyone being watched.</p>
                <div className="hero-actions">
                    <Link href="/login" className="button button-outline">Sign in</Link>
                    <Link href="/login?mode=signup" className="button">Create account <Icon name="arrow"/></Link>
                </div>
            </section>
            <section className="section about-story">
                <div>
                    <p className="section-label">Why we built CalmWork</p>
                    <h2>Work is better when people can speak up—and feel safe doing it.</h2>
                </div>
                <div>
                    <p>It can be difficult to spot when workload or stress is becoming unsustainable. At the same time, tools that watch people at work can undermine the trust that honest feedback depends on.</p>
                    <p>CalmWork takes a different approach: give people practical ways to organize their work and a voluntary way to share how work feels, then help teams learn from patterns without turning personal check-ins into individual performance scores.</p>
                    <p>That balance shapes every part of the product — from the planner people use to structure their own day, to the aggregated reports that help a business understand its teams. Helpful and private are not opposites. Done well, each makes the other possible.</p>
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
            <section className="section about-columns">
                <div>
                    <p className="section-label">Built for both sides of work</p>
                    <h2>One workspace,<br />two perspectives.</h2>
                </div>
                <article>
                    <h3>For employees</h3>
                    <p>Structure your day with a personal planner, calendar, and reminders, record attendance when you choose, and start work sessions on your own terms. When you share a check-in, you are describing how work feels — your individual answers stay private.</p>
                    <Link href="/features" className="text-link">Explore the personal tools <Icon name="arrow" size={18}/></Link>
                </article>
                <article>
                    <h3>For businesses</h3>
                    <p>Invite employees, organize them into teams, and keep attendance, leave, and workspace records in one place. Business reports surface aggregated wellbeing patterns and trends, so leaders can respond to themes early — with conversation, not surveillance.</p>
                    <Link href="/how-it-works" className="text-link">See how CalmWork works <Icon name="arrow" size={18}/></Link>
                </article>
            </section>
            <section className="section about-grid">
                {principles.map((principle) => (
                    <article key={principle.number}>
                        <span>{principle.number}</span>
                        <h2>{principle.title}</h2>
                        <p>{principle.text}</p>
                    </article>
                ))}
            </section>
            <section className="section about-boundaries">
                <p className="section-label">Our commitment</p>
                <h2>Clear boundaries are part of the product.</h2>
                <div className="about-columns">
                    <article>
                        <h3>What CalmWork never does</h3>
                        <ul className="never-list">
                            {neverList.map(([title, text]) => (
                                <li key={title}><Icon name="close" size={20}/><span><strong>{title}.</strong> {text}</span></li>
                            ))}
                        </ul>
                    </article>
                    <article>
                        <h3>What CalmWork always does</h3>
                        <ul>
                            {alwaysList.map(([title, text]) => (
                                <li key={title}><Icon name="check" size={20}/><span><strong>{title}.</strong> {text}</span></li>
                            ))}
                        </ul>
                    </article>
                </div>
                <p className="about-boundary-note">We want teams to have a useful starting point for conversation—not a substitute for listening, context, or professional support. If a signal raises concern, the right next step is a conversation with the person, not a decision made about them from a dashboard.</p>
            </section>
            <section className="cta-strip">
                <div>
                    <p>One small check-in can make a difference.</p>
                    <h2>Build a healthier work rhythm.</h2>
                </div>
                <div className="cta-actions">
                    <Link href="/login" className="button button-ghost-light">Sign in</Link>
                    <Link href="/login?mode=signup" className="button button-light">Create account <Icon name="arrow"/></Link>
                </div>
            </section>
        </main>
        <MarketingFooter />
    </>;
}

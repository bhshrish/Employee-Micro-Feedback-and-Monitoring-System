import Link from "next/link";
import { MarketingNavbar, MarketingFooter } from "@/components/Marketing";
import { Reveal } from "@/components/Reveal";
import { Icon } from "@/components/Icon";

export const metadata = { title: "Features" };

const features = [
    { title: "Productivity planner", text: "Plan tasks, set realistic estimates, and keep track of the work that matters to you.", icon: "clock" },
    { title: "Wellbeing check-in", text: "Use a short weekly form to reflect on mood, stress, and workload.", icon: "shield" },
    { title: "Burnout insights", text: "See wellbeing patterns and spot when stress or workload may need attention.", icon: "bell" },
    { title: "Free reports", text: "Generate and download clear PDF or CSV reports at no extra cost.", icon: "chart" },
    { title: "People management", text: "Invite employees, organize teams, and manage workspace roles.", icon: "users" },
    { title: "Meetings & reminders", text: "Keep events and reminders organized alongside your tasks.", icon: "calendar" },
];

export default function FeaturesPage() {
    return <>
        <MarketingNavbar />
        <main className="page-main">
            <section className="page-hero">
                <p className="section-label">One transparent workspace</p>
                <h1>Clear signals.<br />Clear choices.</h1>
                <p>Personal productivity tools, voluntary wellbeing check-ins, and practical reports—without surveillance or hidden monitoring.</p>
            </section>
            <section className="features section">
                <Reveal>
                    <div className="feature-grid">
                        {features.map((feature, index) => (
                            <article key={feature.title} className={`feature-item feature-${index + 1}`}>
                                <Icon name={feature.icon} size={32}/>
                                <span>0{index + 1}</span>
                                <h3>{feature.title}</h3>
                                <p>{feature.text}</p>
                            </article>
                        ))}
                    </div>
                </Reveal>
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

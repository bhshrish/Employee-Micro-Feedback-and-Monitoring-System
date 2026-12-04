import Link from "next/link";
import { MarketingNavbar, MarketingFooter } from "@/components/Marketing";
import { Reveal } from "@/components/Reveal";
import { Icon } from "@/components/Icon";

export const metadata = { title: "How it works" };

const steps = [
    ["Create a workspace", "Business owners create an organization, invite employees, and organize people into teams."],
    ["Plan and check in", "Employees plan work and voluntarily share short wellbeing check-ins about mood, stress, and workload."],
    ["See clear insights", "Teams receive aggregated, privacy-safe patterns instead of individual surveillance or private responses."],
    ["Act and report", "Managers can review attendance, team signals, and generate free PDF or CSV reports to guide action."],
];

export default function HowItWorksPage() {
    return <>
        <MarketingNavbar />
        <main className="page-main">
            <section className="page-hero compact">
                <p className="section-label">From check-in to insight</p>
                <h1>A healthier rhythm<br />in four steps.</h1>
                <p>CalmWork keeps employee input voluntary, makes privacy boundaries explicit, and turns aggregate signals into useful next steps.</p>
            </section>
            <section className="how section">
                <Reveal>
                    <div className="steps">
                        {steps.map(([title, text], index) => (
                            <article key={title}>
                                <strong>0{index + 1}</strong>
                                <div className="step-line"/>
                                <h3>{title}</h3>
                                <p>{text}</p>
                            </article>
                        ))}
                    </div>
                </Reveal>
            </section>
            <section className="cta-strip">
                <div>
                    <p>Start with a 14-day free trial.</p>
                    <h2>Make work feel more manageable.</h2>
                </div>
                <Link href="/login?mode=signup" className="button button-light">Create account <Icon name="arrow"/></Link>
            </section>
        </main>
        <MarketingFooter />
    </>;
}

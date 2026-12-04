import { AppShell } from "@/components/AppShell";
import { PulseForm } from "@/components/PulseForm";

export const metadata = { title: "Weekly check-in" };

export default function CheckInPage() {
    return <AppShell>
        <div className="check-in-page">
            <header className="app-page-heading">
                <div>
                    <p className="section-label">Weekly check-in</p>
                    <h1>How has work felt this week?</h1>
                    <p>Take a couple of minutes to reflect. There are no right answers.</p>
                </div>
            </header>
            <PulseForm/>
        </div>
    </AppShell>;
}

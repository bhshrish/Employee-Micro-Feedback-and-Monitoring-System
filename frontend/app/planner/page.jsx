import { AppShell } from "@/components/AppShell";
import { EmployeeTools } from "@/components/EmployeeTools";

export const metadata = { title: "Planner" };

export default function PlannerPage() {
    return <AppShell><EmployeeTools initialTab="planner"/></AppShell>;
}

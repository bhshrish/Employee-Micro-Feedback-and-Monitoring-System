import { AppShell } from "@/components/AppShell";
import { EmployeeTools } from "@/components/EmployeeTools";

export const metadata = { title: "Calendar" };

export default function CalendarPage() {
    return <AppShell><EmployeeTools initialTab="calendar"/></AppShell>;
}

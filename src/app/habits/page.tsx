import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { HabitsScreen } from "@/components/screens/habits-screen";

export const metadata: Metadata = {
  title: "Habits",
  description:
    "Build good habits with one tap a day: daily or a few times a week, streaks and best streaks, a 5-week calendar, and optional daily calendar reminders. Saved on your phone, no account needed.",
};

export default function HabitsPage() {
  return (
    <AppShell>
      <HabitsScreen />
    </AppShell>
  );
}

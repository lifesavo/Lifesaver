import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { BirthdaysScreen } from "@/components/screens/birthdays-screen";

export const metadata: Metadata = {
  title: "Birthdays",
  description:
    "Every birthday and anniversary in one list with a countdown, the age they're turning, gift ideas, a quick happy-birthday text, and yearly calendar reminders. Saved on your phone, no contacts access.",
};

export default function BirthdaysPage() {
  return (
    <AppShell>
      <BirthdaysScreen />
    </AppShell>
  );
}

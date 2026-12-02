import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { SubscriptionsScreen } from "@/components/screens/subscriptions-screen";

export const metadata: Metadata = {
  title: "Subscriptions",
  description:
    "Track every streaming, app and gym subscription in one list: price, billing cycle, next renewal, monthly and yearly totals, free trials ending, and calendar reminders before you're charged. Saved on your phone, no bank login.",
};

export default function SubscriptionsPage() {
  return (
    <AppShell>
      <SubscriptionsScreen />
    </AppShell>
  );
}

import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { CardsScreen } from "@/components/screens/cards-screen";

export const metadata: Metadata = {
  title: "Store cards",
  description:
    "All your store rewards and loyalty cards in one place: type the number or scan it from a photo, then show a big scannable barcode at checkout. Saved on your phone, no account needed.",
};

export default function CardsPage() {
  return (
    <AppShell>
      <CardsScreen />
    </AppShell>
  );
}

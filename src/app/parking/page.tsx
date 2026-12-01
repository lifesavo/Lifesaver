import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { ParkingScreen } from "@/components/screens/parking-screen";

export const metadata: Metadata = {
  title: "Parking",
  description:
    "Save where you parked with one tap, add the level or spot, set a meter timer with a calendar alert, and get walking directions back to your car. Saved on your phone, no account needed.",
};

export default function ParkingPage() {
  return (
    <AppShell>
      <ParkingScreen />
    </AppShell>
  );
}

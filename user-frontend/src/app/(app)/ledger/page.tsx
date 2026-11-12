import type { Metadata } from "next";
import { LedgerView } from "@/views/LedgerView";

export const metadata: Metadata = {
  title: "Cash Ledger | Patidar Stone Crusher",
  description: "Money in hand and every cash movement, day by day",
};

export default function LedgerPage() {
  return <LedgerView />;
}

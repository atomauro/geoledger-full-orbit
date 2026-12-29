import type { Metadata } from "next";
import { Playground } from "@/components/playground";

export const metadata: Metadata = { title: "Gold Terminal" };

export default function TerminalPage() {
  return <Playground />;
}

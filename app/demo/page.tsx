import type { Metadata } from "next";
import { Playground } from "@/components/playground";

export const metadata: Metadata = { title: "Judge Playground" };

export default function DemoPage() {
  return <Playground />;
}

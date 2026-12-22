import type { Metadata } from "next";
import { WatchScreen } from "./WatchScreen";

export const metadata: Metadata = { title: "Switchy · Watch" };

export default function WatchPage() {
  return <WatchScreen />;
}

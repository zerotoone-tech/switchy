import type { Metadata } from "next";
import { CameraScreen } from "./CameraScreen";

export const metadata: Metadata = { title: "Switchy · Camera" };

export default function CameraPage() {
  return <CameraScreen />;
}

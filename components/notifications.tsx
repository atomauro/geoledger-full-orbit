"use client";

import { Toaster } from "sileo";
import { useTheme } from "./theme-provider";
import "sileo/styles.css";

export function Notifications() {
  const { theme } = useTheme();
  return (
    <Toaster
      position="top-center"
      theme={theme}
      offset={78}
      options={{
        fill: theme === "dark" ? "#14110b" : "#fffdf7",
        roundness: 16,
        duration: 5000,
        autopilot: { expand: 150, collapse: 60000 },
        styles: {
          title: "geo-toast-title",
          description: "geo-toast-description",
          badge: "geo-toast-badge",
        },
      }}
    />
  );
}

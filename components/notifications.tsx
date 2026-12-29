"use client";

import { Toaster } from "sileo";
import "sileo/styles.css";

export function Notifications() {
  return (
    <Toaster
      position="top-center"
      theme="dark"
      offset={78}
      options={{
        fill: "#14110b",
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

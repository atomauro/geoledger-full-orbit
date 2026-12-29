import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { MobileDock } from "@/components/mobile-dock";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { Notifications } from "@/components/notifications";
import { ThemeProvider } from "@/components/theme-provider";
import { ProtocolProvider } from "@/components/protocol-provider";
import { OrbitPreloader } from "@/components/orbit-preloader";
import { THEME_COLORS, themeInitScript } from "@/lib/theme";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

const SITE_NAME = "GeoLedger Full Orbit";
const SITE_TITLE = "GeoLedger Full Orbit · Institutional Gold RWA on Stellar";
const SITE_DESCRIPTION =
  "GeoLedger is an active on-chain protocol for gold RWA settlement, compliance, and DeFi risk on Stellar Testnet (Protocol 30), with enforced issuance limits and a timelocked redemption escrow.";
const SITE_DESCRIPTION_SHORT = "Active on-chain settlement, compliance, and DeFi risk enforcement for gold-backed GLG on Stellar Protocol 30.";

export const metadata: Metadata = {
  metadataBase: new URL("https://orbit-geoledger.atomauro.com"),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "GeoLedger",
    "GLG",
    "gold-backed token",
    "real-world assets",
    "RWA",
    "Proof of Reserves",
    "Stellar",
    "Soroban",
    "Protocol 30",
    "gold traceability",
  ],
  authors: [{ name: "GeoLedger" }],
  creator: "GeoLedger",
  publisher: "GeoLedger",
  category: "finance",
  manifest: "/manifest.webmanifest",
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    locale: "en_US",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION_SHORT,
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "GeoLedger Full Orbit · Institutional gold settled on Stellar" }],
  },
  twitter: {
    card: "summary_large_image",
    site: "@atomauro",
    creator: "@atomauro",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION_SHORT,
    images: ["/og-image.png"],
  },
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false, email: false, address: false },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: THEME_COLORS.light,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`light ${geist.variable} ${geistMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="font-sans antialiased">
        <ThemeProvider>
          <ProtocolProvider>
          <OrbitPreloader />
          <SiteHeader />
          <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-6 lg:pb-16 md:px-6 md:pt-8">{children}</main>
          <SiteFooter />
          <MobileDock />
          <Notifications />
          </ProtocolProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

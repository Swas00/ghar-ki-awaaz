import type { Metadata, Viewport } from "next";
import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/700.css";
import "@fontsource/hind/400.css";
import "@fontsource/hind/500.css";
import "@fontsource/hind/600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ghar Ki Awaaz · Every voice in your family, in your language",
  description:
    "A family voice-note app where everyone speaks in their own language and hears replies in it. Built with Sarvam AI (Saaras, Mayura, Bulbul, Sarvam 105B).",
};

export const viewport: Viewport = { themeColor: "#c4552d", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col paper-bg">{children}</body>
    </html>
  );
}

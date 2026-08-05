import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "Thinking View",
  description:
    "A read-only inspector for pi session files — trace the reasoning of open-weight models.",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0c",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ink font-sans text-inktext antialiased">
        {/* apply the saved UI scale before first paint so there is no flash */}
        <Script id="ui-scale" strategy="beforeInteractive">
          {`try{var s=localStorage.getItem("tv-ui-scale")||"110";document.documentElement.dataset.uiScale=s}catch(e){}`}
        </Script>
        {children}
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CleanPulse — Client Retention Intelligence for Cleaning Businesses",
  description: "Stop losing clients you didn't know were unhappy. CleanPulse gives cleaning businesses the intelligence to retain more clients, predict churn, and grow revenue.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="bg-gray-950 text-gray-100 min-h-screen">{children}</body>
    </html>
  );
}

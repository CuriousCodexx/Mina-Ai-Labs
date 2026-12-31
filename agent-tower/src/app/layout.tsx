import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Agent Tower", description: "Run a company of AI agents, one floor per department." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

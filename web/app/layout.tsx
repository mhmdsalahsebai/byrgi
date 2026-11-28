import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Outfit } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

// Same type as the public site: Inter for UI, Outfit (regular weight) for display, a mono for code.
const body = Inter({ subsets: ["latin"], variable: "--nf-body", display: "swap" });
const display = Outfit({ subsets: ["latin"], weight: ["300", "400", "500"], variable: "--nf-display", display: "swap" });
const code = JetBrains_Mono({ subsets: ["latin"], variable: "--nf-code", display: "swap" });

export const metadata: Metadata = { title: "Byrgi", description: "Deploy and manage AI infrastructure on your own servers" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // "light" / "dark" from the sidebar toggle; no cookie follows the OS setting.
  const theme = (await cookies()).get("theme")?.value;
  const cls = [body.variable, display.variable, code.variable, theme === "dark" ? "dark" : theme === "light" ? "light" : ""].filter(Boolean).join(" ");
  return (
    <html lang="en" className={cls}>
      <body>{children}</body>
    </html>
  );
}

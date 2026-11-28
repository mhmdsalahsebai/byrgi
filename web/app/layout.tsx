import type { Metadata } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const body = Geist({ subsets: ["latin"], variable: "--nf-body", display: "swap" });
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--nf-display", display: "swap" });
const code = Geist_Mono({ subsets: ["latin"], variable: "--nf-code", display: "swap" });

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

import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = { title: "Byrgi", description: "Deploy and manage AI infrastructure on your own servers" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // "light" / "dark" from the sidebar toggle; no cookie follows the OS setting.
  const theme = (await cookies()).get("theme")?.value;
  const cls = [inter.variable, theme === "dark" ? "dark" : theme === "light" ? "light" : ""].filter(Boolean).join(" ");
  return (
    <html lang="en" className={cls}>
      <body>{children}</body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { AppShellFooter, AppShellHeader } from "@/components/AppShell";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ASSA VCP | Warehouse Operations Suite",
  description: "Scanner, inbound, inventory, dashboard dan tools operasional gudang ASSA (VCP).",
};

// colorScheme: browser HP tidak lagi "memaksa gelap" sendiri (hasilnya sering rusak); tampilan gelap diatur di dark-theme.css
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1219" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        {/* Tema (System/Light/Dark, lib/theme.ts) dipasang sebelum paint supaya tidak berkedip */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        {/* Navigasi & footer seragam untuk semua halaman (mode per route: lib/navigation.ts) */}
        <Suspense fallback={null}>
          <AppShellHeader />
        </Suspense>
        {children}
        <Suspense fallback={null}>
          <AppShellFooter />
        </Suspense>
      </body>
    </html>
  );
}

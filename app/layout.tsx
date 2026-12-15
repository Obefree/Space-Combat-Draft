import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./combat-console.css";

export const metadata: Metadata = {
  title: "Space Combat Draft — боевой прототип",
  description:
    "Hot-seat прототип космической боевой системы: симметричные колоды по 10 карт, случайная рука из 6, выбор 3 стартовых кораблей и 2 волны подкреплений.",
  openGraph: {
    title: "Space Combat Draft",
    description:
      "Играбельный прототип космического боя: колоды по 10 карт, случайная рука из 6, 3 корабля на старте и 2 раунда подкреплений.",
    images: ["/og.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "Space Combat Draft",
    description:
      "Играбельный прототип космического боя с выбором кораблей из руки и пулами кубов игроков.",
    images: ["/og.png"],
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#080e17",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}

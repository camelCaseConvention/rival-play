import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./rival.css";

export const metadata: Metadata = {
  title: "Rival · The Study Clubhouse",
  description: "A little friendly rivalry. Practise, build mastery, and challenge your friends in live quiz rounds.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}


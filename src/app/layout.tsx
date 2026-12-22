import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const title = Plus_Jakarta_Sans({ variable: "--font-title", subsets: ["latin"] });
const body = Plus_Jakarta_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Tamtam OS", template: "%s · Tamtam OS" },
  description: "Stock, achats, recettes, charges et salaires pour restaurants et cafés.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${title.variable} ${body.variable} h-full`}>
      <body className="min-h-full font-sans text-[16px] leading-6">{children}</body>
    </html>
  );
}

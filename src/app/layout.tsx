import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "RestaurantOS", template: "%s · RestaurantOS" },
  description: "Stock, achats, recettes, charges et salaires pour restaurants et cafés.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${inter.variable} h-full`}>
      <body className="min-h-full font-sans text-[15px] leading-6">{children}</body>
    </html>
  );
}

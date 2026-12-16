import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Second Seat Dispatch",
  description: "An airline-style dispatcher for general aviation pilots: live weather, fuel, alternates, an advisory release and flight following.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0b1620" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}

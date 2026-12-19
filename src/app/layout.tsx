import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lyor — Opening day handover",
  description: "Decide which hotel rooms can be promised to the client tonight, with the reason for every decision.",
};

export const viewport: Viewport = { themeColor: "#f3f4f1" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN">
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}

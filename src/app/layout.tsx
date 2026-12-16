import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AVM Ciro Denetimi", template: "%s · AVM Ciro Denetimi" },
  description: "AVM kiracılarının dönemsel ciro beyanlarını toplayan ve belgelerle çapraz denetleyen platform.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}

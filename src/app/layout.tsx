import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/inter-tight";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "AVM Ciro Denetimi", template: "%s · AVM Ciro Denetimi" },
  description: "AVM kiracılarının günlük ciro beyanlarını toplayan, belgeler ve istatistiksel tahminle çapraz denetleyen platform.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}

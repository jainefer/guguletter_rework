import type { Metadata, Viewport } from "next";
import "@fontsource-variable/noto-sans-kr";
import { Providers } from "@/components/Providers";
import { getAppUrl } from "@/lib/app-url";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(getAppUrl()),
  title: "구구레터",
  description: "친구에게 마음을 쪽지로 전하는 구구레터",
  openGraph: {
    title: "구구레터",
    description: "친구에게 마음을 쪽지로 전하는 구구레터",
    images: [
      {
        url: "/images/og-cover.png",
        width: 1200,
        height: 630,
        alt: "구구레터",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "구구레터",
    description: "친구에게 마음을 쪽지로 전하는 구구레터",
    images: ["/images/og-cover.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body
        className="h-full overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)] antialiased"
      >
        <Providers>
          <div className="relative mx-auto h-[100dvh] w-full max-w-[390px] overflow-y-auto overscroll-contain bg-[var(--color-bg)] shadow-[0_0_40px_rgba(0,0,0,0.06)]">
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}

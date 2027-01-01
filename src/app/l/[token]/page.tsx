import type { Metadata } from "next";
import { ErrorState } from "@/components/common/ErrorState";
import { createClient } from "@/lib/supabase/server";
import { getLetterPreview } from "@/server/letter.service";
import { ClaimLetter } from "./ClaimLetter";
import { LockedLetter } from "./LockedLetter";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const preview = await getLetterPreview(token).catch(() => null);
  const title = !preview
    ? "쪽지가 도착했어요"
    : preview.senderName === "익명"
      ? "익명의 친구가 쪽지를 보냈어요"
      : `${preview.senderName}님이 쪽지를 보냈어요`;
  const description = "눌러서 쪽지를 열어보세요 - 구구레터";
  const image = {
    url: "/images/og-letter.png",
    width: 1200,
    height: 630,
    alt: "쪽지가 도착했어요",
  };

  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, images: [image] },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}

export default async function LetterLinkPage({ params }: Props) {
  const { token } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) return <ClaimLetter token={token} />;

  const preview = await getLetterPreview(token);
  if (!preview) {
    return <ErrorState title="존재하지 않는 쪽지예요" homeHref="/" />;
  }
  return <LockedLetter token={token} senderName={preview.senderName} />;
}

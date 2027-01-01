import { requireUserId, route } from "@/server/http";
import { claimLetterByToken } from "@/server/letter.service";

export const POST = route<{ params: Promise<{ token: string }> }>(
  async (_request, { params }) => {
    const userId = await requireUserId();
    const { letter, view } = await claimLetterByToken(
      userId,
      (await params).token
    );
    return Response.json({ data: letter, view });
  }
);

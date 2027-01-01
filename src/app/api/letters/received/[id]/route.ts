import { idSchema, requireUserId, route } from "@/server/http";
import { getReceivedLetter } from "@/server/letter.service";

export const GET = route<{ params: Promise<{ id: string }> }>(
  async (_request, { params }) => {
    const userId = await requireUserId();
    const id = idSchema.parse((await params).id);
    return Response.json({ data: await getReceivedLetter(userId, id) });
  }
);

import { idSchema, requireUserId, route } from "@/server/http";
import { reportLetter } from "@/server/letter.service";

export const POST = route<{ params: Promise<{ id: string }> }>(
  async (_request, { params }) => {
    const userId = await requireUserId();
    const id = idSchema.parse((await params).id);
    return Response.json({ data: await reportLetter(userId, id) });
  }
);

import { z } from "zod";
import { idSchema, readJson, requireUserId, route } from "@/server/http";
import { upsertReaction } from "@/server/letter.service";

const bodySchema = z.object({ emoji: z.string().nullable() });

export const PUT = route<{ params: Promise<{ id: string }> }>(
  async (request, { params }) => {
    const userId = await requireUserId();
    const id = idSchema.parse((await params).id);
    const { emoji } = bodySchema.parse(await readJson(request));
    return Response.json({ data: await upsertReaction(userId, id, emoji) });
  }
);

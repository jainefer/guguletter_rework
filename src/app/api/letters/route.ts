import { z } from "zod";
import { readJson, requireUserId, route } from "@/server/http";
import { createLetter } from "@/server/letter.service";

const bodySchema = z.object({
  receiverId: z.string().uuid().nullish(),
  content: z.string().trim().min(1).max(200),
  senderNickname: z.string().trim().min(1).max(20),
  receiverNickname: z.string().trim().min(1).max(20).nullish(),
  isAnonymous: z.boolean().optional().default(false),
  entryPath: z.enum(["receiver_home", "sender_home"]),
  replyToLetterId: z.string().uuid().nullish(),
});

export const POST = route(async (request) => {
  const senderId = await requireUserId();
  const body = bodySchema.parse(await readJson(request));
  const result = await createLetter({ senderId, ...body });
  return Response.json({ data: result }, { status: 201 });
});

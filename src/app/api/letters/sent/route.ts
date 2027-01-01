import { pageSchema, requireUserId, route } from "@/server/http";
import { listSentLetters } from "@/server/letter.service";

export const GET = route(async (request) => {
  const userId = await requireUserId();
  const query = pageSchema.parse(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  return Response.json({ data: await listSentLetters(userId, query) });
});

import { pageSchema, requireUserId, route } from "@/server/http";
import { listReceivedLetters } from "@/server/letter.service";

export const GET = route(async (request) => {
  const userId = await requireUserId();
  const query = pageSchema.parse(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  return Response.json({ data: await listReceivedLetters(userId, query) });
});

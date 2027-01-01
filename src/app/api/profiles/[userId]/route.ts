import { route } from "@/server/http";
import { getPublicProfile } from "@/server/user.service";

export const GET = route<{ params: Promise<{ userId: string }> }>(
  async (_request, { params }) =>
    Response.json({ data: await getPublicProfile((await params).userId) })
);

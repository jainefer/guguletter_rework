import { z } from "zod";
import { readJson, requireUserId, route } from "@/server/http";
import { ensureOnboardingLetter } from "@/server/letter.service";
import {
  getMyProfile,
  updateMyProfile,
  withdrawUser,
} from "@/server/user.service";

const patchSchema = z.object({
  nickname: z.string().trim().min(1).max(10).optional(),
  status_message: z.string().trim().max(18).nullable().optional(),
});

export const GET = route(async () => {
  const userId = await requireUserId();
  const profile = await getMyProfile(userId);
  const created = await ensureOnboardingLetter(userId, profile.nickname);
  return Response.json({
    data: {
      ...profile,
      received_count: profile.received_count + (created ? 1 : 0),
    },
  });
});

export const PATCH = route(async (request) => {
  const userId = await requireUserId();
  const body = patchSchema.parse(await readJson(request));
  return Response.json({ data: await updateMyProfile(userId, body) });
});

export const DELETE = route(async () => {
  await withdrawUser(await requireUserId());
  return new Response(null, { status: 204 });
});

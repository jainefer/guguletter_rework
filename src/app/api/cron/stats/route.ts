import { NextResponse } from "next/server";
import { AppError } from "@/server/errors";
import { route } from "@/server/http";
import { sendDbStats } from "@/server/stats";

/** Vercel Cron이 하루 한 번 호출한다 (vercel.json) */
export const GET = route(async (request) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    throw new AppError(401, "UNAUTHORIZED", "권한이 없어요.");
  }
  return NextResponse.json({ data: await sendDbStats() });
});

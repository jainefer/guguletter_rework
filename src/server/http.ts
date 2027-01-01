import "server-only";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { AppError } from "./errors";

/** Auth 서버에 확인하므로 탈퇴·폐기된 세션은 토큰 만료 전이라도 거부된다. */
export async function requireUserId(): Promise<string> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error && isAuthRetryableFetchError(error)) throw error;
  if (!data.user) {
    throw new AppError(401, "UNAUTHORIZED", "로그인이 필요해요.");
  }
  return data.user.id;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError(400, "INVALID_JSON", "요청 값을 확인해주세요.");
  }
}

export const idSchema = z.string().uuid();

export const pageSchema = z.object({
  cursor: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().positive().max(50).optional(),
});

/** 라우트 공통 오류 처리 */
export function route<C>(
  handler: (request: Request, context: C) => Promise<Response>
) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      return await handler(request, context);
    } catch (error) {
      if (error instanceof AppError) {
        return NextResponse.json(
          { error: error.code, message: error.message },
          { status: error.status }
        );
      }
      if (error instanceof ZodError) {
        return NextResponse.json(
          { error: "VALIDATION_ERROR", message: "요청 값을 확인해주세요." },
          { status: 400 }
        );
      }
      console.error("[api]", request.method, error);
      return NextResponse.json(
        { error: "INTERNAL", message: "잠시 후 다시 시도해주세요." },
        { status: 500 }
      );
    }
  };
}

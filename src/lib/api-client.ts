export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const { headers, ...rest } = options;
  const finalHeaders = new Headers(headers);

  if (!finalHeaders.has("Content-Type") && rest.body) {
    finalHeaders.set("Content-Type", "application/json");
  }

  // 같은 도메인의 API라 로그인 쿠키가 자동으로 전송된다.
  const res = await fetch(`/api${path}`, {
    ...rest,
    headers: finalHeaders,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const json = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(
      res.status,
      json.error ?? "INTERNAL",
      json.message ?? "요청에 실패했어요."
    );
  }

  return json as T;
}

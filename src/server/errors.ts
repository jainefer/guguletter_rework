/** 사용자에게 그대로 보여줄 수 있는 오류 */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

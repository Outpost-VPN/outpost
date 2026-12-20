export class ServiceError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
    public code?: string,
    public params?: Record<string, string | number>,
  ) {
    super(message);
  }
}

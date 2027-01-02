import { ServiceError } from "@outpost/core/errors";

const maxJsonBodyBytes = 1024 * 1024;

export async function readJsonBody<T = unknown>(
  request: Request,
  options?: { allowEmpty?: boolean },
): Promise<T> {
  if (Number(request.headers.get("content-length")) > maxJsonBodyBytes) throw new ServiceError(413, "Запрос слишком большой", undefined, "request.too_large");
  const contentType = request.headers.get("content-type")?.trim().toLowerCase() ?? "";
  const mediaType = contentType.split(";", 1)[0]?.trim() ?? "";
  if (contentType && mediaType !== "application/json") {
    throw new ServiceError(415, "Ожидался Content-Type: application/json", undefined, "request.unsupported_media_type");
  }
  if (!contentType && Number(request.headers.get("content-length") ?? "0") > 0) {
    throw new ServiceError(415, "Ожидался Content-Type: application/json", undefined, "request.unsupported_media_type");
  }
  const reader = request.body?.getReader();
  if (!reader) {
    if (options?.allowEmpty) return {} as T;
    throw new ServiceError(400, "Ожидался корректный JSON", undefined, "request.invalid_json");
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxJsonBodyBytes) {await reader.cancel(); throw new ServiceError(413, "Запрос слишком большой", undefined, "request.too_large");}
      chunks.push(value);
    }
    if (size === 0) {
      if (options?.allowEmpty) return {} as T;
      throw new ServiceError(400, "Ожидался корректный JSON", undefined, "request.invalid_json");
    }
    if (!contentType) {
      throw new ServiceError(415, "Ожидался Content-Type: application/json", undefined, "request.unsupported_media_type");
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(400, "Ожидался корректный JSON", undefined, "request.invalid_json");
  } finally {reader.releaseLock();}
}

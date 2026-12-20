import { ServiceError } from "@outpost/core/errors";

const maxJsonBodyBytes = 1024 * 1024;

export async function readJsonBody<T = unknown>(request: Request): Promise<T> {
  if (Number(request.headers.get("content-length")) > maxJsonBodyBytes) throw new ServiceError(413, "Запрос слишком большой", undefined, "request.too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new ServiceError(400, "Ожидался корректный JSON", undefined, "request.invalid_json");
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
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(400, "Ожидался корректный JSON", undefined, "request.invalid_json");
  } finally {reader.releaseLock();}
}

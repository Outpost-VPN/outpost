import {createHash, createHmac} from "node:crypto";
import {config} from "../config";
import {deriveToken} from "../security";

export const engineApi = {
  hysteria: "127.0.0.1:9999", xray: "127.0.0.1:10085",
  mihomo: "127.0.0.1:9097", "sing-box": "127.0.0.1:10086",
};

export function engineApiSecret(engine: "mihomo" | "sing-box") {
  const purpose = engine === "mihomo" ? "outpost:mihomo-controller:v1" : "outpost:sing-box-api:v1";
  return createHmac("sha256", config.hysteriaStatsSecret).update(purpose).digest("base64url");
}

// Per-method shared obfuscation password derived from the server secret so it
// never has to be persisted in connection_methods or exposed in audit logs.
export function hy2ObfsPassword(methodId: string) {
  return deriveToken("outpost:hy2-obfs:v1", methodId);
}

export function anytlsWrapperCredentials(methodId: string) {
  return {
    username: `outpost-${createHash("sha256").update(deriveToken("outpost:anytls-wrapper-user:v1", methodId)).digest("hex").slice(0, 12)}`,
    password: deriveToken("outpost:anytls-wrapper:v1", methodId),
  };
}

// Mihomo's Sudoku listener uses a single shared key (UUID or ED25519 pair).
export function sudokuKey(methodId: string) {
  const bytes = createHash("sha256").update(deriveToken("outpost:sudoku:v1", methodId)).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function sudokuPathRoot(methodId: string) {
  return createHash("sha256").update(deriveToken("outpost:sudoku-path:v1", methodId)).digest("hex").slice(0, 12);
}

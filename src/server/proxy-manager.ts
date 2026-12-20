import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import type { ProxyStatus, PublicProxy } from "@/model";
import { store, type StoredProxy } from "./store";

export type ResolvedProxy = {
  id: string;
  host: string;
  port: number;
  protocol: "http:" | "https:";
  username?: string;
  password?: string;
  label: string;
};

// Runtime secret fallback keeps secrets out of plaintext files if no env key is set.
const RUNTIME_KEY = crypto.randomBytes(32);

function getCipherKey(): Buffer {
  const envKey = process.env.PROXY_ENCRYPTION_KEY || process.env.BYOK_ENCRYPTION_KEY || "";
  const decoded = Buffer.from(envKey, "base64");
  if (decoded.length === 32) return decoded;
  return RUNTIME_KEY;
}

function sealSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getCipherKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString("base64");
}

function openSecret(sealed: string): string | null {
  try {
    const buf = Buffer.from(sealed, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getCipherKey(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(-16));
    return Buffer.concat([decipher.update(buf.subarray(12, -16)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function maskUsername(username?: string): string {
  if (!username) return "IP Auth";
  if (username.length <= 3) return `${username[0]}***`;
  return `${username.slice(0, 2)}***${username.slice(-2)}`;
}

export type ParsedProxyInput = {
  host: string;
  port: number;
  protocol: "http:" | "https:";
  username?: string;
  password?: string;
};

/**
 * Supports:
 *   - Webshare bulk format: ip:port:username:password
 *   - URL format: http://username:password@ip:port or https://...
 *   - IP-auth format: ip:port
 */
export function parseProxyLine(raw: string): ParsedProxyInput | null {
  const line = raw.trim();
  if (!line || line.startsWith("#")) return null;

  if (/^https?:\/\//i.test(line)) {
    try {
      const u = new URL(line);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      const host = u.hostname.trim();
      const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
      if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
      return {
        host,
        port,
        protocol: u.protocol,
        username: u.username ? decodeURIComponent(u.username) : undefined,
        password: u.password ? decodeURIComponent(u.password) : undefined,
      };
    } catch {
      return null;
    }
  }

  const parts = line.split(":");
  if (parts.length === 2) {
    const host = parts[0].trim();
    const port = Number(parts[1].trim());
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { host, port, protocol: "http:" };
  }

  if (parts.length >= 4) {
    const host = parts[0].trim();
    const port = Number(parts[1].trim());
    const username = parts[2].trim();
    const password = parts.slice(3).join(":").trim();
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !username) return null;
    return { host, port, protocol: "http:", username, password };
  }

  return null;
}

export function parseProxyBulkText(text: string): {
  parsed: ParsedProxyInput[];
  invalidLines: string[];
} {
  const parsed: ParsedProxyInput[] = [];
  const invalidLines: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const item = parseProxyLine(line);
    if (!item) {
      invalidLines.push(line.slice(0, 60));
      continue;
    }
    const dedupeKey = `${item.host}:${item.port}:${item.username || ""}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      parsed.push(item);
    }
  }
  return { parsed, invalidLines };
}

function toPublicProxy(p: StoredProxy): PublicProxy {
  let effectiveStatus: ProxyStatus = p.status;
  if (!p.enabled) {
    effectiveStatus = "disabled";
  } else if (p.cooldownUntil && Date.parse(p.cooldownUntil) > Date.now()) {
    effectiveStatus = "cooldown";
  } else if (p.status === "cooldown" && (!p.cooldownUntil || Date.parse(p.cooldownUntil) <= Date.now())) {
    effectiveStatus = "ready";
  }

  return {
    id: p.id,
    host: p.host,
    port: p.port,
    protocol: p.protocol,
    usernameMasked: p.usernameMasked,
    hasAuth: Boolean(p.secret),
    label: `${p.host}:${p.port}`,
    enabled: p.enabled,
    status: effectiveStatus,
    outboundIp: p.outboundIp,
    latencyMs: p.latencyMs,
    assignedWorker: p.assignedWorker,
    successCount: p.successCount,
    failCount: p.failCount,
    consecutiveFailures: p.consecutiveFailures,
    cooldownUntil: p.cooldownUntil,
    lastError: p.lastError,
    lastCheckedAt: p.lastCheckedAt,
    lastUsedAt: p.lastUsedAt,
    createdAt: p.createdAt,
  };
}

function resolveProxy(p: StoredProxy): ResolvedProxy | null {
  if (!p.secret) {
    return {
      id: p.id,
      host: p.host,
      port: p.port,
      protocol: p.protocol,
      label: `${p.host}:${p.port}`,
    };
  }
  const decrypted = openSecret(p.secret);
  if (!decrypted) {
    store.updateProxy(p.id, {
      status: "needs_reauth",
      lastError: "Re-add proxy or set BYOK_ENCRYPTION_KEY to persist credentials across restarts.",
    });
    return null;
  }
  try {
    const creds = JSON.parse(decrypted) as { username?: string; password?: string };
    return {
      id: p.id,
      host: p.host,
      port: p.port,
      protocol: p.protocol,
      username: creds.username,
      password: creds.password,
      label: `${p.host}:${p.port}`,
    };
  } catch {
    return null;
  }
}

export function httpsRequestViaProxy(
  targetHost: string,
  targetPath: string,
  headers: Record<string, string>,
  proxy: Pick<ResolvedProxy, "host" | "port" | "protocol" | "username" | "password">,
  timeoutMs = 10000,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const connectHeaders: Record<string, string> = {
      Host: `${targetHost}:443`,
    };
    if (proxy.username !== undefined) {
      const auth = Buffer.from(`${proxy.username}:${proxy.password || ""}`).toString("base64");
      connectHeaders["Proxy-Authorization"] = `Basic ${auth}`;
    }

    const transport = proxy.protocol === "https:" ? https : http;
    const connectReq = transport.request({
      host: proxy.host,
      port: proxy.port,
      method: "CONNECT",
      path: `${targetHost}:443`,
      headers: connectHeaders,
      timeout: timeoutMs,
    });

    connectReq.on("timeout", () => {
      connectReq.destroy(new Error("Proxy connection timed out"));
    });

    connectReq.on("error", (err) => {
      finish(() => reject(err));
    });

    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        const reason =
          res.statusCode === 407
            ? "Proxy authentication failed (HTTP 407)"
            : `Proxy CONNECT failed (HTTP ${res.statusCode})`;
        finish(() => reject(new Error(reason)));
        return;
      }

      const tlsSocket = tls.connect({
        socket,
        servername: targetHost,
      });

      const req = https.request(
        {
          host: targetHost,
          port: 443,
          path: targetPath,
          method: "GET",
          headers: {
            ...headers,
            Host: targetHost,
            Connection: "close",
          },
          createConnection: () => tlsSocket,
          timeout: timeoutMs,
        },
        (targetRes) => {
          let body = "";
          targetRes.setEncoding("utf8");
          targetRes.on("data", (chunk) => {
            body += chunk;
            if (body.length > 2_500_000) {
              targetRes.destroy(new Error("Page exceeds size limit"));
            }
          });
          targetRes.on("end", () => {
            finish(() =>
              resolve({
                status: targetRes.statusCode || 0,
                headers: targetRes.headers,
                body,
              }),
            );
          });
          targetRes.on("error", (err) => finish(() => reject(err)));
        },
      );

      req.on("timeout", () => req.destroy(new Error("Target request timed out")));
      req.on("error", (err) => finish(() => reject(err)));
      req.end();
    });

    connectReq.end();
  });
}

export async function testProxyById(id: string): Promise<PublicProxy | null> {
  const existing = store.getProxy(id);
  if (!existing) return null;

  store.updateProxy(id, { status: "testing", lastError: undefined });
  const resolved = resolveProxy(existing);
  if (!resolved) {
    const updated = store.getProxy(id);
    return updated ? toPublicProxy(updated) : null;
  }

  const started = Date.now();
  try {
    const res = await httpsRequestViaProxy(
      "api.ipify.org",
      "/?format=json",
      { Accept: "application/json", "User-Agent": "Leadscope/1.0" },
      resolved,
      8000,
    );
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Verification HTTP ${res.status}`);
    }
    const data = JSON.parse(res.body) as { ip?: string };
    const latencyMs = Date.now() - started;
    const updated = store.updateProxy(id, {
      status: existing.enabled ? "ready" : "disabled",
      outboundIp: data.ip || existing.host,
      latencyMs,
      consecutiveFailures: 0,
      cooldownUntil: undefined,
      lastError: undefined,
      lastCheckedAt: new Date().toISOString(),
    });
    return updated ? toPublicProxy(updated) : null;
  } catch (err) {
    const updated = store.updateProxy(id, {
      status: "failed",
      lastError: err instanceof Error ? err.message : "Authentication failed",
      lastCheckedAt: new Date().toISOString(),
    });
    return updated ? toPublicProxy(updated) : null;
  }
}

export function rebalanceWorkers(workerCount = 10): PublicProxy[] {
  const all = store.listProxies();
  const now = Date.now();
  const eligible = all.filter(
    (p) =>
      p.enabled &&
      p.status === "ready" &&
      (!p.cooldownUntil || Date.parse(p.cooldownUntil) <= now),
  );

  // Clear old assignments
  for (const p of all) {
    if (p.assignedWorker !== null) {
      store.updateProxy(p.id, { assignedWorker: null });
    }
  }

  // Assign up to 10 workers cleanly round-robin across ready proxies
  for (let i = 0; i < Math.min(eligible.length, workerCount); i++) {
    store.updateProxy(eligible[i].id, { assignedWorker: i + 1 });
  }

  return listPublicProxies();
}

export async function addAndAuthenticateProxies(
  rawText: string,
): Promise<{ added: PublicProxy[]; invalidLines: string[]; duplicates: number }> {
  const { parsed, invalidLines } = parseProxyBulkText(rawText);
  const existing = store.listProxies();
  const existingKeys = new Set(
    existing.map((p) => `${p.host}:${p.port}:${p.usernameMasked}`),
  );

  const created: StoredProxy[] = [];
  let duplicates = 0;

  for (const item of parsed) {
    const masked = maskUsername(item.username);
    const key = `${item.host}:${item.port}:${masked}`;
    if (existingKeys.has(key)) {
      duplicates++;
      continue;
    }
    existingKeys.add(key);

    const secret = item.username
      ? sealSecret(JSON.stringify({ username: item.username, password: item.password || "" }))
      : null;

    const record = store.addProxy({
      host: item.host,
      port: item.port,
      protocol: item.protocol,
      usernameMasked: masked,
      secret,
      enabled: true,
      status: "testing",
      assignedWorker: null,
      successCount: 0,
      failCount: 0,
      consecutiveFailures: 0,
    });
    created.push(record);
  }

  // Auto-authenticate all newly added proxies in parallel (batches of 10)
  const tested: PublicProxy[] = [];
  for (let i = 0; i < created.length; i += 10) {
    const batch = created.slice(i, i + 10);
    const results = await Promise.all(batch.map((p) => testProxyById(p.id)));
    for (const r of results) {
      if (r) tested.push(r);
    }
  }

  rebalanceWorkers(10);
  return { added: tested, invalidLines, duplicates };
}

export async function testAllProxies(): Promise<PublicProxy[]> {
  const all = store.listProxies().filter((p) => p.enabled);
  for (let i = 0; i < all.length; i += 10) {
    await Promise.all(all.slice(i, i + 10).map((p) => testProxyById(p.id)));
  }
  return rebalanceWorkers(10);
}

export function listPublicProxies(): PublicProxy[] {
  return store.listProxies().map(toPublicProxy);
}

export function getProxyForWorker(workerId: number, excludeIds: Set<string> = new Set()): ResolvedProxy | null {
  const now = Date.now();
  const candidates = store.listProxies().filter(
    (p) =>
      p.enabled &&
      !excludeIds.has(p.id) &&
      (p.status === "ready" || p.status === "cooldown") &&
      (!p.cooldownUntil || Date.parse(p.cooldownUntil) <= now),
  );
  if (!candidates.length) return null;

  // Prefer the proxy explicitly assigned to this worker
  const assigned = candidates.find((p) => p.assignedWorker === workerId);
  const chosen = assigned || candidates[(workerId - 1) % candidates.length];
  return resolveProxy(chosen);
}

export function recordProxyOutcome(proxyId: string, ok: boolean, error?: string): void {
  const existing = store.getProxy(proxyId);
  if (!existing) return;

  if (ok) {
    store.updateProxy(proxyId, {
      successCount: existing.successCount + 1,
      consecutiveFailures: 0,
      status: existing.enabled ? "ready" : "disabled",
      cooldownUntil: undefined,
      lastError: undefined,
      lastUsedAt: new Date().toISOString(),
    });
  } else {
    const consecutive = existing.consecutiveFailures + 1;
    const isAuthOrLimit = /407|429|403/.test(error || "");
    const shouldCooldown = consecutive >= 3 || isAuthOrLimit;
    store.updateProxy(proxyId, {
      failCount: existing.failCount + 1,
      consecutiveFailures: consecutive,
      status: shouldCooldown ? "cooldown" : existing.status,
      cooldownUntil: shouldCooldown ? new Date(Date.now() + 60_000).toISOString() : existing.cooldownUntil,
      lastError: error || "Request failed",
      lastUsedAt: new Date().toISOString(),
    });
  }
}

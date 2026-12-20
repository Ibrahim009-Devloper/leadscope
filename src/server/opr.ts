import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import { isValidDomain } from "./crawl-utils";

export const OPEN_PAGERANK_HOST = "openpagerank.keywordseverywhere.com";
export const OPEN_PAGERANK_PATH = "/api/v1.0/getPageRank";

export type ProxyConfig = {
  host: string;
  port: number;
  username?: string;
  password?: string;
  protocol: "http:" | "https:";
};

export type OpenPageRankResult = {
  pageRank: number | null;
  statusCode: number;
  usedProxy: boolean;
  error?: string;
};

/**
 * Parses Open PageRank proxy configuration strictly from server environment variables.
 * Supports either:
 *   - OPEN_PAGERANK_PROXY_URL (e.g. http://user:pass@host:port)
 *   - OPEN_PAGERANK_PROXY_HOST, OPEN_PAGERANK_PROXY_PORT,
 *     OPEN_PAGERANK_PROXY_USER, OPEN_PAGERANK_PROXY_PASS
 */
export function parseProxyConfig(env: NodeJS.ProcessEnv = process.env): ProxyConfig | null {
  const rawUrl = env.OPEN_PAGERANK_PROXY_URL?.trim();
  if (rawUrl) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname;
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      return null;
    }
    const username = parsed.username ? decodeURIComponent(parsed.username) : undefined;
    const password = parsed.password ? decodeURIComponent(parsed.password) : undefined;
    return { host, port, username, password, protocol: parsed.protocol };
  }

  const host = env.OPEN_PAGERANK_PROXY_HOST?.trim();
  const portRaw = env.OPEN_PAGERANK_PROXY_PORT?.trim();
  if (host && portRaw) {
    const port = Number(portRaw);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return null;
    }
    return {
      host,
      port,
      username: env.OPEN_PAGERANK_PROXY_USER?.trim() || undefined,
      password: env.OPEN_PAGERANK_PROXY_PASS?.trim() || undefined,
      protocol: "http:",
    };
  }

  return null;
}

export function extractPageRankValue(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const response = (payload as { response?: unknown }).response;
  if (!Array.isArray(response) || response.length === 0) return null;
  const first = response[0] as { page_rank_decimal?: unknown };
  const val = Number(first?.page_rank_decimal);
  return Number.isFinite(val) ? val : null;
}

function httpsGetViaProxy(
  targetHost: string,
  targetPath: string,
  headers: Record<string, string>,
  proxy: ProxyConfig,
  timeoutMs = 10000,
): Promise<{ status: number; body: string }> {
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
        finish(() => reject(new Error(`Proxy CONNECT failed with HTTP ${res.statusCode}`)));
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
            if (body.length > 512_000) {
              targetRes.destroy(new Error("Response exceeds size limit"));
            }
          });
          targetRes.on("end", () => {
            finish(() => resolve({ status: targetRes.statusCode || 0, body }));
          });
          targetRes.on("error", (err) => {
            finish(() => reject(err));
          });
        },
      );

      req.on("timeout", () => {
        req.destroy(new Error("Open PageRank request timed out"));
      });
      req.on("error", (err) => {
        finish(() => reject(err));
      });
      req.end();
    });

    connectReq.end();
  });
}

/**
 * Fetches Open PageRank for a validated domain.
 * Routes through the configured HTTP CONNECT proxy when proxy env vars are set.
 * Never logs or returns proxy credentials or API keys.
 */
export async function fetchOpenPageRank(
  domain: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OpenPageRankResult> {
  const cleanDomain = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!isValidDomain(cleanDomain)) {
    return { pageRank: null, statusCode: 400, usedProxy: false, error: "Invalid domain" };
  }

  const apiKey = env.OPEN_PAGERANK_KEY?.trim();
  if (!apiKey) {
    return {
      pageRank: null,
      statusCode: 0,
      usedProxy: false,
      error: "OPEN_PAGERANK_KEY not configured",
    };
  }

  const queryPath = `${OPEN_PAGERANK_PATH}?domains[]=${encodeURIComponent(cleanDomain)}`;
  const headers: Record<string, string> = {
    "API-OPR": apiKey,
    Accept: "application/json",
    "User-Agent": "Leadscope/1.0",
  };
  const proxy = parseProxyConfig(env);

  try {
    if (proxy) {
      const res = await httpsGetViaProxy(OPEN_PAGERANK_HOST, queryPath, headers, proxy, 10000);
      const parsed = JSON.parse(res.body) as { error?: string; message?: string };
      if (res.status < 200 || res.status >= 300) {
        return {
          pageRank: null,
          statusCode: res.status,
          usedProxy: true,
          error: parsed.error || `HTTP ${res.status}`,
        };
      }
      return {
        pageRank: extractPageRankValue(parsed),
        statusCode: res.status,
        usedProxy: true,
      };
    }

    const res = await fetch(`https://${OPEN_PAGERANK_HOST}${queryPath}`, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    const parsed = (await res.json()) as { error?: string };
    if (!res.ok) {
      return {
        pageRank: null,
        statusCode: res.status,
        usedProxy: false,
        error: parsed.error || `HTTP ${res.status}`,
      };
    }
    return {
      pageRank: extractPageRankValue(parsed),
      statusCode: res.status,
      usedProxy: false,
    };
  } catch (err) {
    return {
      pageRank: null,
      statusCode: 0,
      usedProxy: Boolean(proxy),
      error: err instanceof Error ? err.message : "Open PageRank request failed",
    };
  }
}

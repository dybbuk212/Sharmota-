import type { Status } from "./types";

export interface ApiItem {
  email: string;
  domain: string;
  status: "pending" | "valid" | "soft_bounce" | "hard_bounce" | "unknown";
  smtp_code: number | null;
  reason: string;
  source: string;
}

export interface ApiJob {
  counts: {
    valid: number;
    soft_bounce: number;
    hard_bounce: number;
    unknown: number;
    pending: number;
  };
  items: ApiItem[];
}

function cleanBase(base: string) {
  return base.trim().replace(/\/+$/, "");
}

export function validApiBase(base: string) {
  try {
    const u = new URL(cleanBase(base));
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

async function request<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(`${cleanBase(base)}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `API ${res.status}`);
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export function startJob(base: string, emails: string[]) {
  return request<{ jobId: string; total: number }>(base, "/api/verify", {
    method: "POST",
    body: JSON.stringify({ emails }),
  });
}

export function getJob(base: string, jobId: string) {
  return request<ApiJob>(base, `/api/verify/${encodeURIComponent(jobId)}`);
}

export function getHealth(base: string) {
  return request<{ ok: boolean; app: string }>(base, "/api/health");
}

export function mapApiStatus(status: ApiItem["status"]): Status {
  if (status === "valid") return "deliverable";
  if (status === "soft_bounce") return "risky_soft";
  if (status === "hard_bounce") return "hard_bounce";
  return "unchecked";
}

export function apiScore(status: ApiItem["status"], code: number | null) {
  if (status === "valid") return code && code >= 200 && code < 300 ? 100 : 96;
  if (status === "soft_bounce") return 45;
  if (status === "hard_bounce") return 0;
  return 0;
}

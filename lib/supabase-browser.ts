"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Browser Supabase client (ported from mvp2). Receives only the public
 * publishable/anon key — elevated keys stay server-side. Consumer and ops
 * sessions use separate storage keys so signing into one never signs into the other.
 */
export type AuthSurface = "consumer" | "ops";

const clients: Partial<Record<AuthSurface, SupabaseClient | null>> = {};

const devRunId = process.env.NODE_ENV === "development" ? process.env.NEXT_PUBLIC_WAYLY_DEV_RUN_ID : undefined;

function clearPreviousDevSessions(runId: string) {
  if (typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    const markerKey = "wayly-nyc-dev-run";
    const previousRunId = storage.getItem(markerKey);
    if (previousRunId === runId) return;
    // A tab holding an older bundle must not erase a newer dev run's session.
    if (previousRunId && Number(previousRunId.split("-")[0]) > Number(runId.split("-")[0])) return;
    for (const surface of ["consumer", "ops"] as const) {
      const prefix = `wayly-nyc-${surface}-auth`;
      const currentKey = `${prefix}-${runId}`;
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index);
        if (key && (key === prefix || key.startsWith(`${prefix}-`)) && key !== currentKey && !key.startsWith(`${currentKey}-`)) storage.removeItem(key);
      }
    }
    storage.setItem(markerKey, runId);
  } catch {
    // Browser storage may be unavailable; Supabase handles that case itself.
  }
}

export function getSupabaseBrowserClient(surface: AuthSurface = "consumer"): SupabaseClient | null {
  if (devRunId) clearPreviousDevSessions(devRunId);
  if (surface in clients) return clients[surface] ?? null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const storageKey = `wayly-nyc-${surface}-auth${devRunId ? `-${devRunId}` : ""}`;
  const client = url && publicKey ? createClient(url, publicKey, { auth: { storageKey } }) : null;
  clients[surface] = client;
  return client;
}

export function isBrowserAuthConfigured() {
  return Boolean(getSupabaseBrowserClient("consumer"));
}

export async function getBrowserAccessToken(surface: AuthSurface = "consumer") {
  const client = getSupabaseBrowserClient(surface);
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  return error ? null : data.session?.access_token ?? null;
}

/** fetch() that attaches the signed-in user's bearer token when there is one. */
export async function authFetch(input: string, init: RequestInit = {}) {
  const token = await getBrowserAccessToken("consumer");
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

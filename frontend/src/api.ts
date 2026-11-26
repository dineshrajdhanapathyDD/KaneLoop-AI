import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = Array.isArray(data.details) ? `: ${data.details.join('; ')}` : '';
    throw new ApiError(res.status, (data.error ?? res.statusText) + details);
  }
  return data as T;
}

/** GET with optional polling. Keeps previous data while refreshing. */
export function useApi<T>(path: string | null, intervalMs = 0) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | undefined>();
  const alive = useRef(true);
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const d = await api<T>('GET', path);
      if (alive.current) { setData(d); setError(undefined); }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    setData(undefined);
    void load();
    const t = intervalMs ? setInterval(load, intervalMs) : undefined;
    return () => { alive.current = false; if (t) clearInterval(t); };
  }, [load, intervalMs]);
  return { data, error, reload: load };
}

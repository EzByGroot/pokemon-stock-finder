export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Aperçu sans serveur (build `npm run build:preview`) : l'API est simulée dans le navigateur. */
export const IS_PREVIEW = import.meta.env.VITE_PREVIEW === '1';
/** Version gratuite autonome (GitHub Pages, `npm run build:standalone`) : API exécutée dans le navigateur avec les vraies sources. */
export const IS_STANDALONE = import.meta.env.VITE_STANDALONE === '1';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  if (IS_PREVIEW) {
    const { mockRequest, MockError } = await import('../preview/mock');
    try {
      return (await mockRequest(method, url, body)) as T;
    } catch (e) {
      throw new ApiError((e as Error).message, e instanceof MockError ? e.status : 500);
    }
  }
  if (IS_STANDALONE) {
    const { localRequest, LocalError } = await import('../standalone/api');
    try {
      return (await localRequest(method, url, body)) as T;
    } catch (e) {
      throw new ApiError((e as Error).message, e instanceof LocalError ? e.status : 500);
    }
  }
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `Erreur ${res.status}`, res.status);
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  put: <T>(url: string) => request<T>('PUT', url, {}),
  del: <T>(url: string) => request<T>('DELETE', url),
};

export function qs(params: Record<string, string | number | boolean | undefined | null | string[]>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    if (Array.isArray(v)) {
      if (v.length) u.set(k, v.join(','));
    } else u.set(k, v === true ? '1' : String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : '';
}

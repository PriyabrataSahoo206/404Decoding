export type BackendTargetMode = 'aistudio_express' | 'netlify_functions' | 'external_server';

/**
 * Resolves the active backend API base route so the app deploys seamlessly
 * to Google AI Studio (Express server.ts), Netlify Functions, or an external FastAPI/Node host.
 */
export function resolveApiEndpoint(actionPath: string): string {
  const externalBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    import.meta.env.VITE_EXTERNAL_API_URL
      ? String(import.meta.env.VITE_EXTERNAL_API_URL).replace(/\/+$/, '')
      : '';

  if (externalBase) {
    return `${externalBase}/api/gemini/${actionPath}`;
  }

  const useNetlifyProxy =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    import.meta.env.VITE_USE_NETLIFY_PROXY === 'true';

  if (useNetlifyProxy) {
    return `/.netlify/functions/gemini-proxy?action=${encodeURIComponent(actionPath)}`;
  }

  return `/api/gemini/${actionPath}`;
}

export async function postApiJson<TResponse>(
  actionPath: string,
  payload: Record<string, unknown>
): Promise<TResponse> {
  const url = resolveApiEndpoint(actionPath);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: actionPath, ...payload }),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        data?.error ||
          `API request to ${url} failed with HTTP status ${response.status}`
      );
    }
    return data as TResponse;
  } finally {
    clearTimeout(timeoutId);
  }
}

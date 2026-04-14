export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: string
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface JsonRequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function requestJson<T>(url: string, init: JsonRequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = init.timeoutMs ?? 10_000;
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeout}ms`)), timeout);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal
    });
    const body = await response.text();
    if (!response.ok) {
      throw new HttpError(`Request failed with ${response.status}`, response.status, body);
    }
    return body ? (JSON.parse(body) as T) : ({} as T);
  } finally {
    clearTimeout(timer);
  }
}

export function resolveUrl(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const trimmedPath = path.startsWith("/") ? path.slice(1) : path;
  return new URL(trimmedPath, normalizedBase).toString();
}

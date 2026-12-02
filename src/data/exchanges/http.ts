export async function fetchJson<T>(url: string, timeoutMs = 12_000): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json() as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Превышено время ожидания ответа биржи');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchFromHosts<T>(hosts: string[], path: string): Promise<T> {
  const errors: string[] = [];
  for (const host of hosts) {
    try {
      return await fetchJson<T>(`${host}${path}`);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'network error');
    }
  }
  throw new Error(errors[0] || 'Биржа недоступна');
}

export function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function uniqueSymbols(symbols: string[]): string[] {
  return Array.from(new Set(symbols));
}
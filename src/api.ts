let csrfToken = '';

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string> | undefined) || {}),
  };

  if (method !== 'GET' && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  const response = await fetch(path, {
    ...options,
    method,
    headers,
    credentials: 'same-origin',
  });

  const data = await response.json().catch(() => ({}));
  if (typeof data.csrf_token === 'string') {
    csrfToken = data.csrf_token;
  }

  if (!response.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong.');
  }

  return data as T;
}

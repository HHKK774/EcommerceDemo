export async function api<T>(path: string, init?: RequestInit, request: typeof fetch = fetch): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('content-type')) headers.set('content-type','application/json');
  const response = await request(path, { ...init, headers });
  const body = await response.json() as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? '操作失败，请稍后重试');
  return body;
}

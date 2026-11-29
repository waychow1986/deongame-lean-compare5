export interface UserSummary {
  id: string;
  username: string;
  chessRating: number;
  pokerBalance: number;
  chessStats: { wins: number; losses: number; draws: number; total: number };
}
export interface ApiErrorBody {
  code: string;
  message: string;
  field?: string;
  roomId?: string;
}
export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) {
    super(body.message);
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T | null> {
  const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
  if (method !== 'GET') {
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
    init.body = JSON.stringify(body ?? {});
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: '网络连接失败，请稍后重试' });
  }
  if (res.status === 204) return null;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? { code: 'INTERNAL', message: '服务器出错，请稍后再试' });
  return data as T;
}

export const fmtInt = (n: number) => (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('en-US');

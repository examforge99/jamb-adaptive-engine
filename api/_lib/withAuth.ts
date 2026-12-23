import { ApiError, requireAuth, type AuthContext } from './auth.js';

export type AuthedHandler<TParams = Record<string, string>> = (
  req: Request,
  ctx: AuthContext & { params: TParams }
) => Promise<Response> | Response;

export function jsonError(status: number, code: ApiError['code'], message: string): Response {
  return new Response(
    JSON.stringify({ error: { code, message } }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}

export function withAuth<TParams = Record<string, string>>(handler: AuthedHandler<TParams>) {
  return async (req: Request, routeContext?: { params?: Promise<TParams> | TParams }): Promise<Response> => {
    try {
      const auth = await requireAuth(req.headers.get('authorization'));
      const params = (await routeContext?.params) ?? ({} as TParams);
      return await handler(req, { ...auth, params });
    } catch (err) {
      if (err instanceof ApiError) {
        return jsonError(err.status, err.code, err.message);
      }
      console.error('Unhandled API error:', err);
      return jsonError(500, 'INTERNAL_ERROR', 'Unexpected server error.');
    }
  };
}

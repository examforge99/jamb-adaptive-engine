import { createClient, type User } from "@supabase/supabase-js";

export class ApiError extends Error {
  readonly status: number;
  readonly code: "UNAUTHORIZED" | "INTERNAL_ERROR";

  constructor(status: number, code: "UNAUTHORIZED" | "INTERNAL_ERROR", message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function extractBearerToken(authorizationHeader: string | string[] | undefined): string {
  const header = Array.isArray(authorizationHeader) ? authorizationHeader[0] : authorizationHeader;
  if (!header) {
    throw new ApiError(401, "UNAUTHORIZED", "Missing Authorization header.");
  }

  const [scheme, token] = header.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw new ApiError(401, "UNAUTHORIZED", "Authorization header must use Bearer <token>.");
  }

  return token;
}

export async function requireAuth(
  authorizationHeader: string | string[] | undefined
): Promise<{ user: User; accessToken: string }> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new ApiError(500, "INTERNAL_ERROR", "Supabase auth env vars are missing.");
  }

  const accessToken = extractBearerToken(authorizationHeader);
  const verifier = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { data, error } = await verifier.auth.getUser(accessToken);
  if (error || !data.user) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid or expired session token.");
  }

  return { user: data.user, accessToken };
}

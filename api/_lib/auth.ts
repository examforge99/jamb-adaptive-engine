import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type EngineClient = SupabaseClient<any, 'jamb_engine'>;

export interface AuthContext {
  user: User;
  accessToken: string;
  /** RLS-enforced client bound to jamb_engine */
  db: EngineClient;
}

function getEnv(name: 'SUPABASE_URL' | 'SUPABASE_ANON_KEY' | 'SUPABASE_SERVICE_ROLE_KEY'): string {
  const value = process.env[name];
  if (!value) {
    throw new ApiError(500, 'INTERNAL_ERROR', `Missing required environment variable: ${name}`);
  }
  return value;
}

export function extractBearerToken(authorizationHeader: string | null | undefined): string {
  if (!authorizationHeader) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Missing Authorization header.');
  }

  const [scheme, token] = authorizationHeader.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Authorization header must use Bearer <token>.');
  }

  return token;
}

export function createRlsClient(accessToken: string): EngineClient {
  return createClient<any, 'jamb_engine'>(getEnv('SUPABASE_URL'), getEnv('SUPABASE_ANON_KEY'), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    db: {
      schema: 'jamb_engine',
    },
  });
}

let cachedAdminClient: EngineClient | null = null;

export function getAdminDb(): EngineClient {
  if (cachedAdminClient) return cachedAdminClient;

  cachedAdminClient = createClient<any, 'jamb_engine'>(getEnv('SUPABASE_URL'), getEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    db: {
      schema: 'jamb_engine',
    },
  });

  return cachedAdminClient;
}

/**
 * Verifies the Bearer JWT against Supabase Auth on every protected API call.
 */
export async function requireAuth(authorizationHeader: string | null | undefined): Promise<AuthContext> {
  const accessToken = extractBearerToken(authorizationHeader);
  const verifier = createClient(getEnv('SUPABASE_URL'), getEnv('SUPABASE_ANON_KEY'), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { data, error } = await verifier.auth.getUser(accessToken);
  if (error || !data.user) {
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired session token.');
  }

  return {
    user: data.user,
    accessToken,
    db: createRlsClient(accessToken),
  };
}

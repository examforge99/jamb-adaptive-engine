import { Pool, QueryResultRow } from "pg";

export interface DbClient {
  query<T extends QueryResultRow = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[] }>;
}

declare global {
  // eslint-disable-next-line no-var
  var __jambEnginePgPool: Pool | undefined;
}

function createServerlessPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured");
  }

  return new Pool({
    connectionString,
    // Serverless best practice: keep pool small per warm instance and require SSL
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: { rejectUnauthorized: false },
  });
}

export function getDbPool(): Pool {
  if (!globalThis.__jambEnginePgPool) {
    globalThis.__jambEnginePgPool = createServerlessPool();
  }
  return globalThis.__jambEnginePgPool;
}

export const db: DbClient = {
  async query<T extends QueryResultRow = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<{ rows: T[] }> {
    const pool = getDbPool();
    const result = await pool.query<T>(sql, params);
    return { rows: result.rows };
  },
};

import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

export interface DbClient {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<T>>;
}

declare global {
  // eslint-disable-next-line no-var
  var __jambEnginePgPool: Pool | undefined;
}

function shouldUseSsl(connectionString: string): boolean {
  if (process.env.PGSSLMODE === "disable") return false;
  if (
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1")
  ) {
    return false;
  }
  return true;
}

export function getDbPool(): Pool {
  if (globalThis.__jambEnginePgPool) {
    return globalThis.__jambEnginePgPool;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({
    connectionString,
    max: 1,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: shouldUseSsl(connectionString)
      ? { rejectUnauthorized: false }
      : undefined,
  });

  if (process.env.NODE_ENV !== "production") {
    globalThis.__jambEnginePgPool = pool;
  } else {
    globalThis.__jambEnginePgPool = pool;
  }

  return pool;
}

export const db: DbClient = {
  query: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<T>> => getDbPool().query<T>(text, values),
};

export async function withTransaction<T>(
  fn: (client: DbClient) => Promise<T>
): Promise<T> {
  const client: PoolClient = await getDbPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the original error if rollback also fails
    }
    throw err;
  } finally {
    client.release();
  }
}

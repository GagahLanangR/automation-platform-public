import postgres, { type Sql } from 'postgres';

import { getDatabasePoolConfig, getDatabaseUrl } from '@/lib/env';

type QueryError = {
  code?: string;
  details?: string;
  message: string;
};

type QueryResponse<T> = {
  data: T | null;
  error: QueryError | null;
  count?: number | null;
};

type OrderOptions = {
  ascending?: boolean;
};

type SelectOptions = {
  count?: 'exact';
};

type FilterCondition =
  | {
      type: 'eq';
      column: string;
      value: unknown;
    }
  | {
      type: 'in';
      column: string;
      values: unknown[];
    }
  | {
      type: 'ilike';
      column: string;
      value: string;
    }
  | {
      type: 'lt';
      column: string;
      value: unknown;
    }
  | {
      type: 'lte';
      column: string;
      value: unknown;
    }
  | {
      type: 'gte';
      column: string;
      value: unknown;
    }
  | {
      type: 'neq';
      column: string;
      value: unknown;
    }
  | {
      type: 'not';
      column: string;
      operator: string;
      value: unknown;
    }
  | {
      type: 'or';
      filters: Array<{
        column: string;
        value: unknown;
      }>;
    };

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const globalSqlCache = globalThis as typeof globalThis & {
  __automationPlatformSql?: Sql;
};

function toQueryError(error: unknown): QueryError {
  const fallback = 'Database query failed';

  if (!error || typeof error !== 'object') {
    return { message: fallback };
  }

  const typed = error as Record<string, unknown>;
  return {
    message:
      typeof typed.message === 'string' && typed.message.trim()
        ? typed.message
        : fallback,
    code: typeof typed.code === 'string' ? typed.code : undefined,
    details: typeof typed.detail === 'string' ? typed.detail : undefined,
  };
}

function quoteIdentifierPart(part: string): string {
  const trimmed = part.trim();
  if (!IDENTIFIER_PATTERN.test(trimmed)) {
    throw new Error(`Unsafe SQL identifier: ${part}`);
  }
  return `"${trimmed}"`;
}

function quoteIdentifierPath(identifierPath: string): string {
  return identifierPath
    .split('.')
    .map((part) => quoteIdentifierPart(part))
    .join('.');
}

function selectClauseFromText(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '*') {
    return '*';
  }

  const tokens = trimmed
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return '*';
  }

  return tokens.map((token) => quoteIdentifierPath(token)).join(', ');
}

export function getDatabaseSql(): Sql {
  if (process.env.NODE_ENV !== 'test' && globalSqlCache.__automationPlatformSql) {
    return globalSqlCache.__automationPlatformSql;
  }

  const poolConfig = getDatabasePoolConfig();
  const sql = postgres(getDatabaseUrl(), {
    max: poolConfig.max,
    idle_timeout: poolConfig.idleTimeoutSeconds,
    connect_timeout: poolConfig.connectTimeoutSeconds,
    connection: {
      statement_timeout: poolConfig.statementTimeoutMs,
    },
    prepare: false,
  });

  if (process.env.NODE_ENV !== 'test') {
    globalSqlCache.__automationPlatformSql = sql;
  }

  return sql;
}

function getSql(): Sql {
  return getDatabaseSql();
}

class NeonQueryBuilder {
  private readonly tableName: string;

  private selectClause = '*';

  private hasExplicitSelect = false;

  private readonly filters: FilterCondition[] = [];

  private orderBy: { ascending: boolean; column: string } | null = null;

  private rowLimit: number | null = null;

  private rowOffset: number | null = null;

  private expectSingle = false;

  private exactCount = false;

  private updatePayload: Record<string, unknown> | null = null;

  private deleteMode = false;

  constructor(tableName: string) {
    this.tableName = tableName;
  }

  select(value: string, options?: SelectOptions): NeonQueryBuilder {
    this.selectClause = selectClauseFromText(value);
    this.hasExplicitSelect = true;
    this.exactCount = options?.count === 'exact';
    return this;
  }

  update(value: Record<string, unknown>): NeonQueryBuilder {
    this.updatePayload = value;
    return this;
  }

  delete(options?: SelectOptions): NeonQueryBuilder {
    this.deleteMode = true;
    this.exactCount = options?.count === 'exact';
    return this;
  }

  eq(column: string, value: unknown): NeonQueryBuilder {
    this.filters.push({ type: 'eq', column, value });
    return this;
  }

  in(column: string, values: unknown[]): NeonQueryBuilder {
    this.filters.push({ type: 'in', column, values });
    return this;
  }

  neq(column: string, value: unknown): NeonQueryBuilder {
    this.filters.push({ type: 'neq', column, value });
    return this;
  }

  not(column: string, operator: string, value: unknown): NeonQueryBuilder {
    this.filters.push({ type: 'not', column, operator, value });
    return this;
  }

  ilike(column: string, value: string): NeonQueryBuilder {
    this.filters.push({ type: 'ilike', column, value });
    return this;
  }

  lt(column: string, value: unknown): NeonQueryBuilder {
    this.filters.push({ type: 'lt', column, value });
    return this;
  }

  lte(column: string, value: unknown): NeonQueryBuilder {
    this.filters.push({ type: 'lte', column, value });
    return this;
  }

  gte(column: string, value: unknown): NeonQueryBuilder {
    this.filters.push({ type: 'gte', column, value });
    return this;
  }

  or(expression: string): NeonQueryBuilder {
    const filters = expression
      .split(',')
      .map((segment) => segment.trim())
      .filter((segment) => segment.length > 0)
      .map((segment) => {
        const [column, operator, ...valueParts] = segment.split('.');
        if (operator !== 'eq' || !column || valueParts.length === 0) {
          throw new Error(`Unsupported OR filter expression: ${segment}`);
        }

        return {
          column,
          value: valueParts.join('.'),
        };
      });

    this.filters.push({ type: 'or', filters });
    return this;
  }

  order(column: string, options?: OrderOptions): NeonQueryBuilder {
    this.orderBy = {
      column,
      ascending: options?.ascending !== false,
    };
    return this;
  }

  limit(value: number): NeonQueryBuilder {
    this.rowLimit = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    return this;
  }

  range(from: number, to: number): NeonQueryBuilder {
    const normalizedFrom = Number.isFinite(from) && from >= 0 ? Math.floor(from) : 0;
    const normalizedTo =
      Number.isFinite(to) && to >= normalizedFrom ? Math.floor(to) : normalizedFrom;
    this.rowOffset = normalizedFrom;
    this.rowLimit = normalizedTo - normalizedFrom + 1;
    return this;
  }

  maybeSingle(): NeonQueryBuilder {
    this.expectSingle = true;
    return this;
  }

  private buildWhereClauses(params: unknown[]) {
    const whereClauses: string[] = [];

    for (const filter of this.filters) {
      if (filter.type === 'eq') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        if (filter.value === null) {
          whereClauses.push(`${quotedColumn} IS NULL`);
          continue;
        }

        params.push(filter.value);
        whereClauses.push(`${quotedColumn} = $${params.length}`);
        continue;
      }

      if (filter.type === 'in') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        if (filter.values.length === 0) {
          return {
            whereClauses,
            returnsEmptySet: true,
          };
        }

        const placeholders = filter.values.map((value) => {
          params.push(value);
          return `$${params.length}`;
        });
        whereClauses.push(`${quotedColumn} IN (${placeholders.join(', ')})`);
        continue;
      }

      if (filter.type === 'ilike') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        params.push(filter.value);
        whereClauses.push(`${quotedColumn} ILIKE $${params.length}`);
        continue;
      }

      if (filter.type === 'lt') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        params.push(filter.value);
        whereClauses.push(`${quotedColumn} < $${params.length}`);
        continue;
      }

      if (filter.type === 'lte') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        params.push(filter.value);
        whereClauses.push(`${quotedColumn} <= $${params.length}`);
        continue;
      }

      if (filter.type === 'gte') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        params.push(filter.value);
        whereClauses.push(`${quotedColumn} >= $${params.length}`);
        continue;
      }

      if (filter.type === 'neq') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        if (filter.value === null) {
          whereClauses.push(`${quotedColumn} IS NOT NULL`);
        } else {
          params.push(filter.value);
          whereClauses.push(`${quotedColumn} != $${params.length}`);
        }
        continue;
      }

      if (filter.type === 'not') {
        const quotedColumn = quoteIdentifierPath(filter.column);
        const op = filter.operator.toLowerCase();
        if (op === 'is') {
          if (filter.value === null) {
            whereClauses.push(`${quotedColumn} IS NOT NULL`);
          } else {
            params.push(filter.value);
            whereClauses.push(`${quotedColumn} IS NOT $${params.length}`);
          }
        } else if (op === 'eq') {
          if (filter.value === null) {
            whereClauses.push(`${quotedColumn} IS NOT NULL`);
          } else {
            params.push(filter.value);
            whereClauses.push(`${quotedColumn} != $${params.length}`);
          }
        } else {
          throw new Error(`Unsupported .not() operator: ${filter.operator}`);
        }
        continue;
      }

      if (filter.filters.length === 0) {
        continue;
      }

      const orClauses = filter.filters.map((item) => {
        const quotedColumn = quoteIdentifierPath(item.column);
        params.push(item.value);
        return `${quotedColumn} = $${params.length}`;
      });
      whereClauses.push(`(${orClauses.join(' OR ')})`);
    }

    return {
      whereClauses,
      returnsEmptySet: false,
    };
  }

  private buildSelectQueryTextAndParams() {
    const params: unknown[] = [];
    const { whereClauses, returnsEmptySet } = this.buildWhereClauses(params);

    if (returnsEmptySet) {
      return {
        params,
        queryText: '',
        returnsEmptySet: true,
      };
    }

    let queryText = `SELECT ${this.selectClause} FROM ${quoteIdentifierPath(this.tableName)}`;

    if (whereClauses.length > 0) {
      queryText += ` WHERE ${whereClauses.join(' AND ')}`;
    }

    if (this.orderBy) {
      const orderDirection = this.orderBy.ascending ? 'ASC' : 'DESC';
      queryText += ` ORDER BY ${quoteIdentifierPath(this.orderBy.column)} ${orderDirection}`;
    }

    const effectiveLimit = this.expectSingle
      ? 1
      : this.rowLimit && this.rowLimit > 0
        ? this.rowLimit
        : null;

    if (effectiveLimit !== null) {
      queryText += ` LIMIT ${effectiveLimit}`;
    }

    if (!this.expectSingle && this.rowOffset !== null && this.rowOffset > 0) {
      queryText += ` OFFSET ${this.rowOffset}`;
    }

    return {
      params,
      queryText,
      returnsEmptySet: false,
    };
  }

  private buildUpdateQueryTextAndParams() {
    const payload = this.updatePayload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return {
        params: [] as unknown[],
        queryText: '',
        hasError: true,
        errorMessage: 'Invalid update payload',
        returnsEmptySet: false,
      };
    }

    const columns = Object.keys(payload).filter((column) => IDENTIFIER_PATTERN.test(column));
    if (columns.length === 0) {
      return {
        params: [] as unknown[],
        queryText: '',
        hasError: true,
        errorMessage: 'Update payload has no valid columns',
        returnsEmptySet: false,
      };
    }

    const params: unknown[] = [];
    const setClauses = columns.map((column) => {
      params.push(payload[column] ?? null);
      return `${quoteIdentifierPart(column)} = $${params.length}`;
    });
    const { whereClauses, returnsEmptySet } = this.buildWhereClauses(params);

    if (returnsEmptySet) {
      return {
        params,
        queryText: '',
        hasError: false,
        errorMessage: '',
        returnsEmptySet: true,
      };
    }

    let queryText = `UPDATE ${quoteIdentifierPath(this.tableName)} SET ${setClauses.join(', ')}`;
    if (whereClauses.length > 0) {
      queryText += ` WHERE ${whereClauses.join(' AND ')}`;
    }
    if (this.hasExplicitSelect) {
      queryText += ` RETURNING ${this.selectClause}`;
    }

    return {
      params,
      queryText,
      hasError: false,
      errorMessage: '',
      returnsEmptySet: false,
    };
  }

  private buildDeleteQueryTextAndParams() {
    const params: unknown[] = [];
    const { whereClauses, returnsEmptySet } = this.buildWhereClauses(params);

    if (returnsEmptySet) {
      return {
        params,
        queryText: '',
        returnsEmptySet: true,
      };
    }

    let queryText = `DELETE FROM ${quoteIdentifierPath(this.tableName)}`;
    if (whereClauses.length > 0) {
      queryText += ` WHERE ${whereClauses.join(' AND ')}`;
    }

    return {
      params,
      queryText,
      returnsEmptySet: false,
    };
  }

  async execute(): Promise<QueryResponse<unknown[] | Record<string, unknown> | null>> {
    try {
      if (this.deleteMode) {
        const { queryText, params, returnsEmptySet } = this.buildDeleteQueryTextAndParams();
        if (returnsEmptySet) {
          return {
            data: this.hasExplicitSelect ? [] : null,
            error: null,
            count: this.exactCount ? 0 : null,
          };
        }

        const sql = getSql();
        if (this.exactCount || this.hasExplicitSelect) {
          const returningClause = this.hasExplicitSelect ? this.selectClause : '1';
          const rows = await sql.unsafe<Record<string, unknown>[]>(
            `${queryText} RETURNING ${returningClause}`,
            params as any[]
          );

          return {
            data: this.hasExplicitSelect ? rows : null,
            error: null,
            count: this.exactCount ? rows.length : null,
          };
        }

        await sql.unsafe(queryText, params as any[]);
        return {
          data: null,
          error: null,
          count: null,
        };
      }

      if (this.updatePayload) {
        const {
          queryText,
          params,
          hasError,
          errorMessage,
          returnsEmptySet,
        } = this.buildUpdateQueryTextAndParams();
        if (hasError) {
          return {
            data: null,
            error: { message: errorMessage || 'Failed to build update query' },
          };
        }
        if (returnsEmptySet) {
          return {
            data: this.hasExplicitSelect ? [] : null,
            error: null,
          };
        }

        const sql = getSql();
        if (this.hasExplicitSelect) {
          const rows = await sql.unsafe<Record<string, unknown>[]>(
            queryText,
            params as any[]
          );

          if (this.expectSingle) {
            return {
              data: rows[0] ?? null,
              error: null,
            };
          }

          return {
            data: rows,
            error: null,
          };
        }

        await sql.unsafe(queryText, params as any[]);
        return {
          data: null,
          error: null,
        };
      }

      const { queryText, params, returnsEmptySet } = this.buildSelectQueryTextAndParams();

      if (returnsEmptySet) {
        return {
          data: this.expectSingle ? null : [],
          error: null,
          count: this.exactCount ? 0 : null,
        };
      }

      const sql = getSql();
      let count: number | null = null;
      if (this.exactCount && !this.expectSingle) {
        const countQueryText = queryText
          .replace(/^SELECT\s+.+?\s+FROM\s+/i, 'SELECT COUNT(*)::int AS total FROM ')
          .replace(/\s+ORDER BY\s+.+$/i, '')
          .replace(/\s+LIMIT\s+\d+(\s+OFFSET\s+\d+)?$/i, '');
        const countRows = await sql.unsafe<Array<{ total?: number | string }>>(
          countQueryText,
          params as any[]
        );
        const rawCount = countRows[0]?.total;
        count =
          typeof rawCount === 'number'
            ? rawCount
            : typeof rawCount === 'string'
              ? Number.parseInt(rawCount, 10)
              : 0;
      }
      const rows = await sql.unsafe<Record<string, unknown>[]>(
        queryText,
        params as any[]
      );

      if (this.expectSingle) {
        return {
          data: rows[0] ?? null,
          error: null,
          count,
        };
      }

      return {
        data: rows,
        error: null,
        count,
      };
    } catch (error) {
      return {
        data: null,
        error: toQueryError(error),
      };
    }
  }

  async insert(
    value: Record<string, unknown> | Array<Record<string, unknown>>
  ): Promise<QueryResponse<null>> {
    try {
      const rows = Array.isArray(value) ? value : [value];
      if (rows.length === 0) {
        return {
          data: null,
          error: null,
        };
      }

      const firstRow = rows[0];
      if (!firstRow || typeof firstRow !== 'object' || Array.isArray(firstRow)) {
        return {
          data: null,
          error: {
            message: 'Invalid insert payload',
          },
        };
      }

      const columns = Object.keys(firstRow).filter((column) => IDENTIFIER_PATTERN.test(column));
      if (columns.length === 0) {
        return {
          data: null,
          error: {
            message: 'Insert payload has no valid columns',
          },
        };
      }

      const params: unknown[] = [];
      const valueTuples = rows.map((row) => {
        const rowRecord =
          row && typeof row === 'object' && !Array.isArray(row)
            ? (row as Record<string, unknown>)
            : {};
        const placeholders = columns.map((column) => {
          params.push(rowRecord[column] ?? null);
          return `$${params.length}`;
        });
        return `(${placeholders.join(', ')})`;
      });

      const queryText = [
        `INSERT INTO ${quoteIdentifierPath(this.tableName)}`,
        `(${columns.map((column) => quoteIdentifierPart(column)).join(', ')})`,
        `VALUES ${valueTuples.join(', ')}`,
      ].join(' ');

      const sql = getSql();
      await sql.unsafe(queryText, params as any[]);

      return {
        data: null,
        error: null,
      };
    } catch (error) {
      return {
        data: null,
        error: toQueryError(error),
      };
    }
  }

  then<TResult1 = QueryResponse<unknown[] | Record<string, unknown> | null>, TResult2 = never>(
    onfulfilled?:
      | ((value: QueryResponse<unknown[] | Record<string, unknown> | null>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

type RpcArguments = Record<string, unknown>;

function isJsonArgumentName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return normalized.endsWith('_json') || normalized.endsWith('_jsonb');
}

function buildRpcArgumentPlaceholder(
  name: string,
  value: unknown,
  params: unknown[]
): string {
  if (isJsonArgumentName(name)) {
    params.push(JSON.stringify(value));
    // Cast through ::text so the parameter is inferred as text. With a bare
    // ::jsonb cast Postgres infers the param itself as jsonb and postgres.js
    // then JSON.stringifies the already-stringified value again, so every
    // scalar arrived as a jsonb *string* ("465" instead of 465) — breaking
    // value_type checks and accumulating quotes on each save.
    return `${quoteIdentifierPath(name)} => ($${params.length}::text)::jsonb`;
  }

  params.push(value);
  return `${quoteIdentifierPath(name)} => $${params.length}`;
}

class NeonSupabaseCompatClient {
  from(tableName: string): NeonQueryBuilder {
    return new NeonQueryBuilder(tableName);
  }

  async rpc(functionName: string, args: RpcArguments): Promise<QueryResponse<unknown[]>> {
    try {
      const entries = Object.entries(args ?? {});
      const params: unknown[] = [];

      const namedArguments = entries.map(([name, value]) =>
        buildRpcArgumentPlaceholder(name, value, params)
      );

      const queryText =
        namedArguments.length > 0
          ? `SELECT * FROM ${quoteIdentifierPath(functionName)}(${namedArguments.join(', ')})`
          : `SELECT * FROM ${quoteIdentifierPath(functionName)}()`;

      const sql = getSql();
      const rows = await sql.unsafe<unknown[]>(queryText, params as any[]);

      return {
        data: rows,
        error: null,
      };
    } catch (error) {
      return {
        data: null,
        error: toQueryError(error),
      };
    }
  }
}

let cachedCompatClient: NeonSupabaseCompatClient | null = null;

export function getSupabaseServer() {
  if (cachedCompatClient) return cachedCompatClient;

  cachedCompatClient = new NeonSupabaseCompatClient();
  return cachedCompatClient;
}

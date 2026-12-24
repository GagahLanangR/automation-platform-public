"""Database client for worker runtime (Neon/PostgreSQL)."""

from __future__ import annotations

import re
import threading
from typing import Any
from uuid import UUID

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from worker_runtime.config import WorkerConfig


class SupabaseClientError(RuntimeError):
    """Raised when database request fails."""

    def __init__(
        self,
        message: str,
        *,
        category: str = "db_unknown",
        retryable: bool = True,
    ):
        super().__init__(message)
        self.category = category
        self.retryable = retryable


def classify_database_exception(exc: Exception) -> tuple[str, bool]:
    """Classify DB failures without exposing connection strings or secrets."""
    message = str(exc).lower()
    exc_name = type(exc).__name__.lower()

    connection_full_tokens = [
        "too many connections",
        "remaining connection slots are reserved",
        "connection limit exceeded",
        "too many clients",
        "max_connections",
    ]
    if any(token in message for token in connection_full_tokens):
        return "db_connection_full", True

    transient_tokens = [
        "timeout",
        "timed out",
        "could not connect",
        "connection refused",
        "connection reset",
        "connection aborted",
        "server closed the connection",
        "temporarily",
        "try again",
        "network",
    ]
    if "operationalerror" in exc_name or any(token in message for token in transient_tokens):
        return "db_connection_unavailable", True

    schema_tokens = [
        "undefined table",
        "undefined column",
        "does not exist",
        "syntax error",
        "invalid input syntax",
        "violates not-null constraint",
        "violates foreign key constraint",
    ]
    if "programmingerror" in exc_name or any(token in message for token in schema_tokens):
        return "db_query_or_schema_error", False

    return "db_unknown", True


def _safe_exception_message(exc: Exception) -> str:
    text = str(exc).strip()
    if not text:
        return type(exc).__name__
    text = re.sub(r"postgres(?:ql)?://[^\s]+", "postgresql://<redacted>", text, flags=re.IGNORECASE)
    if len(text) > 300:
        return text[:297] + "..."
    return text


class SupabaseClient:
    """Compatibility adapter that keeps the previous repository interface."""

    _RPC_ARG_CASTS: dict[str, str] = {
        # Enum needed by complete_queue_item().
        "p_result_status": "public.batch_item_status",
        # JSON payloads are jsonb in DB functions.
        "p_payload": "jsonb",
        "p_error_payload": "jsonb",
        "p_result_payload": "jsonb",
        "p_artifacts": "jsonb",
    }

    def __init__(
        self,
        *,
        database_url: str,
        database_pool_max: int = 2,
        database_idle_timeout_seconds: int = 10,
        database_connect_timeout_seconds: int = 10,
        application_name: str = "automation-platform-worker",
    ):
        self.database_url = database_url
        self.database_pool_max = max(1, int(database_pool_max))
        self.database_idle_timeout_seconds = max(1, int(database_idle_timeout_seconds))
        self.database_connect_timeout_seconds = max(1, int(database_connect_timeout_seconds))
        self.application_name = application_name.strip() or "automation-platform-worker"
        self._connection_slots = threading.BoundedSemaphore(self.database_pool_max)

    @classmethod
    def from_config(cls, config: WorkerConfig) -> "SupabaseClient":
        return cls(
            database_url=config.database_url,
            database_pool_max=config.database_pool_max,
            database_idle_timeout_seconds=config.database_idle_timeout_seconds,
            database_connect_timeout_seconds=config.database_connect_timeout_seconds,
            application_name=config.worker_name,
        )

    @staticmethod
    def _qualified(name: str) -> sql.Identifier:
        return sql.Identifier("public", name)

    @staticmethod
    def _to_uuid_if_possible(value: Any) -> Any:
        if not isinstance(value, str):
            return value

        text = value.strip()
        if not text:
            return text

        try:
            return UUID(text)
        except ValueError:
            return value

    def _adapt_value(self, value: Any) -> Any:
        if isinstance(value, (dict, list)):
            return Jsonb(value)

        return self._to_uuid_if_possible(value)

    def _execute(
        self,
        statement: sql.Composable,
        params: list[Any],
        *,
        fetch_rows: bool,
    ) -> list[dict[str, Any]]:
        try:
            idle_timeout_ms = self.database_idle_timeout_seconds * 1000
            with self._connection_slots:
                with psycopg.connect(
                    self.database_url,
                    autocommit=True,
                    row_factory=dict_row,
                    connect_timeout=self.database_connect_timeout_seconds,
                    application_name=self.application_name,
                    options=f"-c idle_in_transaction_session_timeout={idle_timeout_ms}",
                ) as conn:
                    with conn.cursor() as cur:
                        cur.execute(statement, params)

                        if not fetch_rows or cur.description is None:
                            return []

                        rows = cur.fetchall()
                        return [dict(row) for row in rows]
        except Exception as exc:  # pragma: no cover - runtime guard
            category, retryable = classify_database_exception(exc)
            safe_message = _safe_exception_message(exc)
            raise SupabaseClientError(
                (
                    "Database operation failed "
                    f"category={category} retryable={retryable}: {safe_message}"
                ),
                category=category,
                retryable=retryable,
            ) from exc

    def call_rpc(self, rpc_name: str, payload: dict[str, Any]) -> Any:
        filtered_payload = {
            key: value for key, value in payload.items() if value is not None
        }

        params: list[Any] = []
        arg_fragments: list[sql.Composable] = []
        for key, value in filtered_payload.items():
            cast_type = self._RPC_ARG_CASTS.get(key)
            if cast_type:
                arg_fragments.append(
                    sql.SQL("{} => {}::{}").format(
                        sql.Identifier(key),
                        sql.Placeholder(),
                        sql.SQL(cast_type),
                    )
                )
            else:
                arg_fragments.append(
                    sql.SQL("{} => {}").format(sql.Identifier(key), sql.Placeholder())
                )
            params.append(self._adapt_value(value))

        if arg_fragments:
            statement = sql.SQL("select * from {}({})").format(
                self._qualified(rpc_name),
                sql.SQL(", ").join(arg_fragments),
            )
        else:
            statement = sql.SQL("select * from {}()").format(self._qualified(rpc_name))

        return self._execute(statement, params, fetch_rows=True)

    def select(
        self,
        table: str,
        *,
        columns: list[str] | None = None,
        filters: dict[str, Any] | None = None,
        limit: int | None = None,
        order_by: str | None = None,
        ascending: bool = True,
    ) -> list[dict[str, Any]]:
        selected_columns = [column for column in (columns or []) if column.strip()]
        if selected_columns:
            select_fragment = sql.SQL(", ").join(
                sql.Identifier(column) for column in selected_columns
            )
        else:
            select_fragment = sql.SQL("*")

        statement = sql.SQL("select {} from {}").format(
            select_fragment,
            self._qualified(table),
        )

        params: list[Any] = []
        where_fragments: list[sql.Composable] = []
        for column, raw_filter in (filters or {}).items():
            operation, parsed_value = self._parse_filter_expression(raw_filter)
            column_identifier = sql.Identifier(column)

            if operation == "is-null":
                where_fragments.append(sql.SQL("{} is null").format(column_identifier))
                continue

            if operation == "in":
                values_list = parsed_value if isinstance(parsed_value, list) else []
                if not values_list:
                    where_fragments.append(sql.SQL("false"))
                    continue

                placeholders = []
                for item in values_list:
                    placeholders.append(sql.Placeholder())
                    params.append(self._adapt_value(item))

                where_fragments.append(
                    sql.SQL("{} in ({})").format(
                        column_identifier,
                        sql.SQL(", ").join(placeholders),
                    )
                )
                continue

            where_fragments.append(
                sql.SQL("{} = {}").format(column_identifier, sql.Placeholder())
            )
            params.append(self._adapt_value(parsed_value))

        if where_fragments:
            statement += sql.SQL(" where {}").format(sql.SQL(" and ").join(where_fragments))

        if order_by and order_by.strip():
            statement += sql.SQL(" order by {} {}").format(
                sql.Identifier(order_by.strip()),
                sql.SQL("asc" if ascending else "desc"),
            )

        if limit is not None:
            try:
                limit_value = max(0, int(limit))
            except (TypeError, ValueError):
                limit_value = 0
            statement += sql.SQL(" limit {}").format(sql.Literal(limit_value))

        return self._execute(statement, params, fetch_rows=True)

    def insert(
        self,
        table: str,
        values: dict[str, Any],
        *,
        return_representation: bool = False,
    ) -> Any:
        if not values:
            raise SupabaseClientError("Insert values cannot be empty")

        columns = list(values.keys())
        statement = sql.SQL("insert into {} ({}) values ({})").format(
            self._qualified(table),
            sql.SQL(", ").join(sql.Identifier(column) for column in columns),
            sql.SQL(", ").join(sql.Placeholder() for _ in columns),
        )

        if return_representation:
            statement += sql.SQL(" returning *")

        params = [self._adapt_value(values[column]) for column in columns]
        rows = self._execute(statement, params, fetch_rows=return_representation)
        return rows if return_representation else None

    def upsert(
        self,
        table: str,
        values: dict[str, Any],
        *,
        on_conflict: str,
        return_representation: bool = False,
    ) -> Any:
        if not values:
            raise SupabaseClientError("Upsert values cannot be empty")

        columns = list(values.keys())
        conflict_columns = [part.strip() for part in on_conflict.split(",") if part.strip()]
        if not conflict_columns:
            raise SupabaseClientError("on_conflict must contain at least one column")

        statement = sql.SQL("insert into {} ({}) values ({}) on conflict ({}) ").format(
            self._qualified(table),
            sql.SQL(", ").join(sql.Identifier(column) for column in columns),
            sql.SQL(", ").join(sql.Placeholder() for _ in columns),
            sql.SQL(", ").join(sql.Identifier(column) for column in conflict_columns),
        )

        update_columns = [column for column in columns if column not in conflict_columns]
        if update_columns:
            update_assignments = [
                sql.SQL("{} = excluded.{}").format(
                    sql.Identifier(column),
                    sql.Identifier(column),
                )
                for column in update_columns
            ]
            statement += sql.SQL("do update set {} ").format(sql.SQL(", ").join(update_assignments))
        else:
            statement += sql.SQL("do nothing ")

        if return_representation:
            statement += sql.SQL("returning *")

        params = [self._adapt_value(values[column]) for column in columns]
        rows = self._execute(statement, params, fetch_rows=return_representation)
        return rows if return_representation else None

    @staticmethod
    def _parse_filter_expression(raw_value: Any) -> tuple[str, Any]:
        if isinstance(raw_value, str) and raw_value.startswith("eq."):
            value = raw_value[3:]
            if value.lower() == "null":
                return "is-null", None
            return "eq", value

        if isinstance(raw_value, str) and raw_value.startswith("in.(") and raw_value.endswith(")"):
            inner = raw_value[4:-1]
            parts = [part.strip() for part in inner.split(",") if part.strip()]
            return "in", parts

        return "eq", raw_value

    def update(
        self,
        table: str,
        *,
        filters: dict[str, Any],
        values: dict[str, Any],
        return_representation: bool = False,
    ) -> Any:
        if not values:
            raise SupabaseClientError("Update values cannot be empty")
        if not filters:
            raise SupabaseClientError("Update filters cannot be empty")

        params: list[Any] = []

        set_fragments: list[sql.Composable] = []
        for column, value in values.items():
            set_fragments.append(
                sql.SQL("{} = {}").format(sql.Identifier(column), sql.Placeholder())
            )
            params.append(self._adapt_value(value))

        where_fragments: list[sql.Composable] = []
        for column, raw_filter in filters.items():
            operation, parsed_value = self._parse_filter_expression(raw_filter)
            column_identifier = sql.Identifier(column)

            if operation == "is-null":
                where_fragments.append(sql.SQL("{} is null").format(column_identifier))
                continue

            if operation == "in":
                values_list = parsed_value if isinstance(parsed_value, list) else []
                if not values_list:
                    where_fragments.append(sql.SQL("false"))
                    continue

                placeholders = []
                for item in values_list:
                    placeholders.append(sql.Placeholder())
                    params.append(self._adapt_value(item))

                where_fragments.append(
                    sql.SQL("{} in ({})").format(
                        column_identifier,
                        sql.SQL(", ").join(placeholders),
                    )
                )
                continue

            where_fragments.append(
                sql.SQL("{} = {}").format(column_identifier, sql.Placeholder())
            )
            params.append(self._adapt_value(parsed_value))

        statement = sql.SQL("update {} set {} where {}").format(
            self._qualified(table),
            sql.SQL(", ").join(set_fragments),
            sql.SQL(" and ").join(where_fragments),
        )

        if return_representation:
            statement += sql.SQL(" returning *")

        rows = self._execute(statement, params, fetch_rows=return_representation)
        return rows if return_representation else None


def create_supabase_client(config: WorkerConfig) -> SupabaseClient:
    return SupabaseClient.from_config(config)

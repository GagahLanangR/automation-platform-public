"""Entrypoint for starting stage-1 worker runtime."""

from worker_runtime.main import main


if __name__ == "__main__":
    raise SystemExit(main())

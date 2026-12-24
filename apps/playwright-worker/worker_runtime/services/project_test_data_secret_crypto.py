"""Decrypt Project Test Data secret envelopes for worker runtime.

Only the worker should call this module. UI/API/AI paths must keep using masked
metadata and must never expose decrypted values.
"""

from __future__ import annotations

import base64
import json
import os
import re
from typing import Any


ALGORITHM = "aes-256-gcm"
KEY_LENGTH_BYTES = 32


class ProjectTestDataSecretError(ValueError):
    """Safe error for Project Test Data runtime secret failures."""


def _load_aesgcm_class():
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    except Exception as exc:  # pragma: no cover - depends on deployment env
        raise ProjectTestDataSecretError(
            "Dependency cryptography belum tersedia di worker untuk decrypt Project Test Data."
        ) from exc
    return AESGCM


def _read_secret_key() -> bytes:
    raw = str(os.getenv("PROJECT_TEST_DATA_SECRET_KEY") or "").strip()
    if not raw:
        raise ProjectTestDataSecretError(
            "PROJECT_TEST_DATA_SECRET_KEY wajib diisi di worker sebelum memakai secret Project Test Data."
        )

    candidates: list[bytes] = []
    if re.fullmatch(r"[a-fA-F0-9]{64}", raw):
        candidates.append(bytes.fromhex(raw))

    try:
        candidates.append(base64.b64decode(raw, validate=True))
    except Exception:
        pass

    candidates.append(raw.encode("utf-8"))

    for candidate in candidates:
        if len(candidate) == KEY_LENGTH_BYTES:
            return candidate

    raise ProjectTestDataSecretError(
        "PROJECT_TEST_DATA_SECRET_KEY worker harus 32 byte. Gunakan random 32-byte base64 atau 64 karakter hex."
    )


def _decode_base64_field(value: Any, field_name: str) -> bytes:
    if not isinstance(value, str) or not value.strip():
        raise ProjectTestDataSecretError(f"Format secret Project Test Data tidak valid: {field_name}.")
    try:
        return base64.b64decode(value, validate=True)
    except Exception as exc:
        raise ProjectTestDataSecretError(
            f"Format secret Project Test Data tidak valid: {field_name}."
        ) from exc


def decrypt_project_test_data_secrets(envelope: Any) -> dict[str, str]:
    if not isinstance(envelope, dict):
        raise ProjectTestDataSecretError("Format secret Project Test Data tidak dikenali.")
    if envelope.get("version") != 1 or envelope.get("algorithm") != ALGORITHM:
        raise ProjectTestDataSecretError("Format secret Project Test Data tidak dikenali.")

    payload = envelope.get("payload")
    if not isinstance(payload, dict):
        raise ProjectTestDataSecretError("Format secret Project Test Data tidak valid: payload.")

    iv = _decode_base64_field(payload.get("iv"), "iv")
    tag = _decode_base64_field(payload.get("tag"), "tag")
    ciphertext = _decode_base64_field(payload.get("ciphertext"), "ciphertext")

    try:
        AESGCM = _load_aesgcm_class()
        plaintext = AESGCM(_read_secret_key()).decrypt(iv, ciphertext + tag, None)
        parsed = json.loads(plaintext.decode("utf-8"))
    except ProjectTestDataSecretError:
        raise
    except Exception as exc:
        raise ProjectTestDataSecretError(
            "Secret Project Test Data gagal didecrypt. Periksa key worker dan format data."
        ) from exc

    if not isinstance(parsed, dict):
        return {}

    return {
        str(key): str(value)
        for key, value in parsed.items()
        if key and value is not None
    }

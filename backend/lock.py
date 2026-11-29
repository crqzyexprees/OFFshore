"""The App lock: a password asked for when SplitLens starts, or after "Lock now".

While locked, the API answers nothing but the lock's own routes. It keeps
someone at this computer out of the app; it does not encrypt the data on disk
(an encrypted Backup or disk encryption does that)."""

import base64
import hashlib
import hmac
import json
import os
import threading
import time
from pathlib import Path

from backend.backup import write_private

MIN_PASSWORD = 6
# scrypt cost: ~0.1 s per guess on a laptop.
_N, _R, _P = 2**15, 8, 1
_WRONG_DELAY = 1.0  # seconds; slows guessing through the API


class LockError(ValueError):
    pass


def _hash(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, maxmem=64 * 1024 * 1024, dklen=32)


class AppLock:
    def __init__(self, path: Path):
        self.path = path
        self._guard = threading.Lock()
        self.locked = self.is_set()  # a set password is asked for on every start

    def is_set(self) -> bool:
        return self.path.exists()

    def _matches(self, password: str) -> bool:
        try:
            saved = json.loads(self.path.read_text())
            salt, expected = base64.b64decode(saved["salt"]), base64.b64decode(saved["hash"])
        except (OSError, ValueError, KeyError) as e:
            raise LockError("The App lock's file is damaged. Delete it to remove the lock: " + str(self.path)) from e
        return hmac.compare_digest(_hash(password, salt), expected)

    def _check(self, password: str | None) -> None:
        if not self._matches(password or ""):
            time.sleep(_WRONG_DELAY)
            raise LockError("That password isn't right.")

    def unlock(self, password: str) -> None:
        with self._guard:
            if self.is_set():
                self._check(password)
            self.locked = False

    def lock(self) -> None:
        if not self.is_set():
            raise LockError("Set a password first.")
        self.locked = True

    def set_password(self, new: str, current: str | None = None) -> None:
        """Sets the password, or changes it (which needs the current one)."""
        with self._guard:
            if self.is_set():
                self._check(current)
            if len(new) < MIN_PASSWORD:
                raise LockError(f"Use at least {MIN_PASSWORD} characters.")
            salt = os.urandom(16)
            data = {"salt": base64.b64encode(salt).decode(), "hash": base64.b64encode(_hash(new, salt)).decode()}
            write_private(self.path, json.dumps(data).encode())

    def remove(self, current: str) -> None:
        with self._guard:
            if not self.is_set():
                return
            self._check(current)
            self.path.unlink()
            self.locked = False

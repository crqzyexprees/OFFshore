"""The App lock (backend/lock.py) and how the API behaves while locked."""

import pytest

from backend import lock
from backend.lock import AppLock, LockError
from tests.test_api import client  # noqa: F401  (fixture)


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(lock, "_WRONG_DELAY", 0)


def test_password_lifecycle(tmp_path):
    path = tmp_path / "app-lock.json"
    app_lock = AppLock(path)
    assert not app_lock.is_set() and not app_lock.locked
    with pytest.raises(LockError, match="at least"):
        app_lock.set_password("short")
    app_lock.set_password("correct horse")
    assert oct(path.stat().st_mode & 0o777) == "0o600" and "correct horse" not in path.read_text()

    # Next start: locked until the password is given.
    again = AppLock(path)
    assert again.locked
    with pytest.raises(LockError, match="isn't right"):
        again.unlock("wrong")
    assert again.locked
    again.unlock("correct horse")
    assert not again.locked

    with pytest.raises(LockError, match="isn't right"):
        again.set_password("new password", current="wrong")
    again.set_password("new password", current="correct horse")
    with pytest.raises(LockError):
        again.unlock("correct horse")
    again.remove("new password")
    assert not path.exists() and not AppLock(path).locked


def test_lock_now_needs_a_password(tmp_path):
    with pytest.raises(LockError, match="Set a password"):
        AppLock(tmp_path / "x.json").lock()


def test_a_damaged_lock_file_says_how_to_recover(tmp_path):
    path = tmp_path / "app-lock.json"
    path.write_text("{not json")
    with pytest.raises(LockError, match="Delete it"):
        AppLock(path).unlock("anything")


def test_locked_api_answers_only_the_lock(client):  # noqa: F811
    assert client.get("/api/lock").json()["set"] is False
    assert client.post("/api/lock").status_code == 400  # nothing to lock with yet
    assert client.put("/api/lock", json={"new": "hunter22"}).json() == {"set": True, "locked": False, "min_password": 6}

    assert client.post("/api/lock").json()["locked"] is True
    blocked = client.get("/api/accounts")
    assert blocked.status_code == 423 and blocked.json()["detail"] == "SplitLens is locked."
    assert client.post("/api/lock/unlock", json={"password": "nope"}).status_code == 400
    assert client.get("/api/accounts").status_code == 423

    assert client.post("/api/lock/unlock", json={"password": "hunter22"}).json()["locked"] is False
    assert client.get("/api/accounts").status_code == 200
    assert client.post("/api/lock/remove", json={"password": "hunter22"}).json()["set"] is False

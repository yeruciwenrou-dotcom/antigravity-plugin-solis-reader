"""Serialize each read, change and atomic replacement across reader processes."""
from __future__ import annotations

import os
import time
from contextlib import contextmanager
from functools import wraps
from pathlib import Path


@contextmanager
def file_lock(path: Path):
    """Use a separate file description on each acquisition, including within a process."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a+b") as fp:
        if os.name == "nt":
            import msvcrt
            # Byte-range locks can extend past EOF. Avoid LK_LOCK's one-second polling.
            fp.seek(0)
            deadline = time.monotonic() + 5
            while True:
                try:
                    msvcrt.locking(fp.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except PermissionError:
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(0.01)
            try:
                yield
            finally:
                fp.seek(0)
                msvcrt.locking(fp.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(fp.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fp.fileno(), fcntl.LOCK_UN)


def serialized(resource):
    def decorate(fn):
        @wraps(fn)
        def write(data_dir: Path, *args, **kwargs):
            with file_lock(data_dir / f".{resource}.lock"):
                return fn(data_dir, *args, **kwargs)
        return write
    return decorate

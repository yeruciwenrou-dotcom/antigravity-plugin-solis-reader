"""Keep test subprocesses independent of the invoking editor and its credentials."""
from __future__ import annotations

import os
from pathlib import Path


def isolated_environment(root: str | Path) -> dict[str, str]:
    home = Path(root).resolve()
    data = str(home)
    inherited = ("PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "LC_CTYPE", "LC_ALL")
    env = {key: os.environ[key] for key in inherited if key in os.environ}
    env.update(HOME=data, USERPROFILE=data, PYTHONIOENCODING="utf-8", TMPDIR=data, TMP=data, TEMP=data,
               PLUGIN_DATA=data, VOICE_READER_DATA_DIR=data, PYTHONDONTWRITEBYTECODE="1",
               ANTIGRAVITY_APP_DATA_DIR=str(home / "host"))
    return env


def link_fixture(link: Path, target: Path) -> bool:
    """Standard Windows accounts may lack SeCreateSymbolicLinkPrivilege."""
    try:
        link.symlink_to(target)
    except OSError as exc:
        if getattr(exc, "winerror", 0) == 1314:
            return False
        raise
    return True

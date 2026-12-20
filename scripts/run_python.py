"""Start a bundled entry point, including on Macs whose system Python is older."""
import os
import runpy
import shutil
import subprocess
import sys
from pathlib import Path


def bootstrap():
    override = os.environ.get("VOICE_READER_PYTHON")
    if not override and sys.version_info >= (3, 10):
        sys.argv.pop(0)
        runpy.run_path(sys.argv[0], run_name="__main__")
        return
    candidates = [shutil.which(override) or override] if override else [
        shutil.which("python3.15"), shutil.which("python3.14"), shutil.which("python3.13"), shutil.which("python3.12"),
        shutil.which("python3.11"), shutil.which("python3.10"),
        shutil.which("python") if os.name == "nt" else None,
        "/opt/homebrew/bin/python3", "/usr/local/bin/python3",
        "/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
    ]
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    for candidate in candidates:
        if candidate and Path(candidate).is_file():
            try:
                check = subprocess.run(
                    [candidate, "-c", "import sys; sys.exit(sys.version_info < (3,10))"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    timeout=3, creationflags=creationflags,
                )
                if check.returncode == 0:
                    args = [candidate, "-X", "utf8", "-B", *sys.argv[1:]]
                    if os.name == "nt":
                        sys.exit(subprocess.call(args, creationflags=creationflags))
                    os.execv(candidate, args)
            except (OSError, subprocess.TimeoutExpired):
                continue
    sys.exit("Solis Reader needs Python 3.10+. Use a newer Python to run tools/install.py. / 请用 Python 3.10 或更高版本运行 tools/install.py。")


if __name__ == "__main__":
    bootstrap()

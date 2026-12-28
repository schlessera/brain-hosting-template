"""Inject one invalid protocol input in a throwaway container's writable layer.

Keep every check in place. Never add a test override to the shipped program.
"""
import os
from pathlib import Path
import sys

assert os.getuid() == 0
program = Path("/usr/local/lib/brain-identity/helper.py")
changes = {
    # After the coordinator check, present a path absent from the bind list.
    "unbound": ('        path = request["view"]', '        path = "/store/other"'),
    # Lose the launch view, or change the submitted identity after mounts.
    "missing": ('        record["view"] = path', '        pass'),
    "different": ('    # The caller selects neither', '    request["worker"]["start"] = "0"\n    # The caller selects neither'),
    # Return an extra handle from the worker-UID inspector.
    "extra": ('"ino": info.st_ino}, [fd])', '"ino": info.st_ino}, [fd, fd])'),
}
needle, replacement = changes[sys.argv[1]]
source = program.read_text()
assert source.count(needle) == 1
program.chmod(0o600)
program.write_text(source.replace(needle, replacement))
program.chmod(0o444)

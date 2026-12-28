"""Offline transition of the two fixed, explicitly mounted stage-1 roots.

Run as the existing owner with all capabilities dropped. The operator must
quiesce writers, check manager recovery, and retain a cold backup first.
"""
import hashlib
import json
import os
import sqlite3
import stat
import sys

BRAIN = "/store/brain"
STATE = "/state"
MARKER = STATE + "/.worker-identity-v1"
LEASE = STATE + "/brain-ui.db.native-leases.sqlite"
DIRECTORY = os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW


def require(condition, reason):
    if not condition:
        raise SystemExit(reason)


def check_mounts():
    with open("/proc/self/mountinfo") as stream:
        paths = [line.split()[4] for line in stream]
    for root in (BRAIN, STATE):
        require(paths.count(root) == 1, "mount each selected root exactly once")
        require(not any(path.startswith(root + "/") for path in paths), "nested mount")
    require(not os.path.samefile(BRAIN, STATE), "shared state root")


def check_leases():
    # Immutable avoids creating a journal during a dry run. Never ignore an
    # unapplied journal or WAL by inspecting the main file in isolation.
    for suffix in ("-wal", "-journal"):
        if os.path.lexists(LEASE + suffix):
            require(os.lstat(LEASE + suffix).st_size == 0, "drain the lease journal first")
    if os.path.lexists(LEASE):
        db = sqlite3.connect("file:" + LEASE + "?mode=ro&immutable=1", uri=True)
        try:
            db.execute("PRAGMA trusted_schema = OFF")
            require(db.execute("PRAGMA quick_check").fetchall() == [("ok",)], "unsafe lease file")
            for table in ("native_root_leases", "native_pool_leases"):
                require(not db.execute("SELECT 1 FROM " + table + " LIMIT 1").fetchone(),
                        "reconcile retained leases before migration")
        finally:
            db.close()


def target(path, info, directory):
    mode = stat.S_IMODE(info.st_mode)
    require(info.st_gid == 10001 and info.st_uid == 10001, "unexpected owner")
    require(not mode & (stat.S_ISUID | stat.S_ISVTX | (0 if directory else stat.S_ISGID)),
            "unexpected special mode")
    require(not mode & 0o002, "world-writable input")
    if path == STATE or path.startswith(STATE + "/"):
        return 0o700 if directory else mode & 0o700
    if path == BRAIN:
        return 0o2775
    # Grant group writes only for already shared, owner-writable entries.
    # Preserve private subdirectories and never add world or execute bits.
    shared = 0o050 if directory else 0o040
    if mode & shared != shared:
        return mode
    return mode | ((mode & 0o200) >> 3) | (stat.S_ISGID if directory else 0)


def inspect(path, fd, directory, rows):
    info = os.fstat(fd)
    require(directory or stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "special or linked input")
    require(not any(name.startswith("system.posix_acl_") for name in os.listxattr(fd)), "review ACLs")
    rows.append((path, info.st_dev, info.st_ino, info.st_mode, target(path, info, directory)))


def inventory():
    rows = []
    check_mounts()
    for root in (STATE, BRAIN):
        with os.scandir(root) as entries:
            if root == STATE:
                require(any(e.name == "home" and e.is_dir(follow_symlinks=False) for e in entries),
                        "missing persistent home")
        device = os.lstat(root).st_dev
        def fail(error):
            raise error
        for path, folders, files, parent in os.fwalk(root, onerror=fail, follow_symlinks=False):
            require(os.fstat(parent).st_dev == device, "unexpected filesystem")
            inspect(path, parent, True, rows)
            for name in folders + files:
                item = path + "/" + name
                info = os.stat(name, dir_fd=parent, follow_symlinks=False)
                if stat.S_ISLNK(info.st_mode):
                    # Only internal links in the content install are expected.
                    modules = BRAIN + "/node_modules/"
                    require(item.startswith(modules) and not os.path.isabs(os.readlink(name, dir_fd=parent))
                            and os.path.realpath(item, strict=True).startswith(modules), "unexpected symlink")
                    continue
                require(info.st_dev == device, "unexpected filesystem")
                if stat.S_ISDIR(info.st_mode):
                    continue
                require(stat.S_ISREG(info.st_mode), "special file")
                fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
                try:
                    inspect(item, fd, False, rows)
                finally:
                    os.close(fd)
    check_leases()
    return sorted(rows)


def migrate():
    require(os.getuid() == os.geteuid() == os.getgid() == 10001, "run as the stage-1 owner")
    require(sys.argv[1:] == ["plan"] or len(sys.argv) == 3 and sys.argv[1] == "apply",
            "expected plan or apply REVIEWED_DIGEST")
    rows = inventory()
    changes = [r for r in rows if stat.S_IMODE(r[3]) != r[4]]
    digest = hashlib.sha256(json.dumps(rows).encode()).hexdigest()
    if os.path.lexists(MARKER):
        with open(MARKER, "rb") as stream:
            require(stream.read(4) == b"v1\n" and not changes, "layout changed after migration")
        print("Already migrated")
        return
    if sys.argv[1] == "plan":
        for path, _, _, mode, wanted in changes:
            print(json.dumps(path), oct(stat.S_IMODE(mode)), "->", oct(wanted))
        print(digest)
        return
    require(sys.argv[2] == digest, "layout changed since plan")
    for path, dev, ino, mode, wanted in changes:
        fd = os.open(path, DIRECTORY if stat.S_ISDIR(mode) else os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        try:
            info = os.fstat(fd)
            require((info.st_dev, info.st_ino, info.st_mode) == (dev, ino, mode), "input changed")
            require(target(path, info, stat.S_ISDIR(mode)) == wanted, "target changed")
            os.fchmod(fd, wanted)
        finally:
            os.close(fd)
    require(all(stat.S_IMODE(mode) == wanted for _, _, _, mode, wanted in inventory()), "verification failed")
    os.umask(0o077)
    with open(MARKER, "xb") as stream:
        stream.write(b"v1\n")
        stream.flush()
        os.fsync(stream.fileno())
    print("Verified stage-1 volume migration")


if __name__ == "__main__":
    migrate()

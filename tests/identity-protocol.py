"""Refusals at the installed setuid entry point, with real seqpacket FDs."""
import array
import json
import os
import socket
import subprocess
import uuid

HELPER = "/usr/local/bin/brain-worker-identity"


def identity(pid):
    with open("/proc/%d/stat" % pid) as stream:
        return {"pid": pid, "start": stream.read().rsplit(") ", 1)[1].split()[19]}


def denied(operation, request, reason, descriptor=False):
    local, remote = socket.socketpair(socket.AF_UNIX, socket.SOCK_SEQPACKET)
    with local, remote:
        local.settimeout(8)
        fd = remote.fileno()
        child = subprocess.Popen([HELPER, "--brain-worker-identity-v1", operation, str(fd)],
                                 pass_fds=(fd,), env={}, stdin=subprocess.DEVNULL)
        remote.close()
        rights = [(socket.SOL_SOCKET, socket.SCM_RIGHTS, array.array("i", [0]))] if descriptor else []
        local.sendmsg([json.dumps(request).encode()], rights)
        data, ancillary, flags, _ = local.recvmsg(65537, 512)
        assert not flags and not ancillary
        refusal = json.loads(data)
        assert refusal["ok"] is False and reason in refusal["reason"], refusal
        assert child.wait(timeout=8) == 125


supervisor = identity(os.getpid())
server = dict(identity(os.getppid()), uid=10001)
request = dict(version=1, launch=str(uuid.uuid4()), supervisor=supervisor, server=server)
denied("launch", dict(request, version=True), "version")
denied("launch", dict(request, launch="../Ithaca"), "invalid_launch")
denied("launch", dict(request, supervisor=dict(supervisor, start="0")), "reused_pid")
denied("launch", dict(request, supervisor=server), "unauthorized_supervisor")
denied("launch", request, "untrusted_supervisor")
denied("signal", dict(request, signal="KILL"), "No such file")
denied("mounts", request, "unexpected_descriptors", True)
denied("cleanup", request, "unexpected_descriptors", True)
print("Refused malformed identity, unrelated peer, stale PID, unknown launch and unexpected descriptors")

denied("view", request, "unexpected_descriptors", True)
denied("view", request, "No such file")
# An otherwise identical request on a socket made by a different parent
# must be rejected at entry, without a protocol reply or any descriptors.
local, remote = socket.socketpair(socket.AF_UNIX, socket.SOCK_SEQPACKET)
with local, remote:
    local.settimeout(8)
    local.send(json.dumps(request).encode())
    peer = os.fork()
    if peer == 0:
        local.close()
        fd = remote.fileno()
        child = subprocess.run([HELPER, "--brain-worker-identity-v1", "view", str(fd)],
                               pass_fds=(fd,), env={}, stdin=subprocess.DEVNULL, timeout=8)
        os._exit(0 if child.returncode == 125 else 1)
    remote.close()
    assert os.waitpid(peer, 0) == (peer, 0)
    try:
        assert local.recvmsg(65537, 512)[:2] == (b"", [])
    except ConnectionResetError:
        pass
print("View refused an unrelated socket owner and request descriptors")

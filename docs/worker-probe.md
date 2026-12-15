# Checking the container worker profile

Run this check on an isolated Linux Docker host before using an image.
Use a fresh checkout, a local frozen build and disposable storage. The test
creates a Docker volume with a fictional brain. It never needs a login,
provider key, network connection or real brain. Keep production data off
the test host.

## Prepare the profile

Docker 29.10.1 uses [Moby seccomp v0.3.0](https://github.com/moby/moby/blob/54cd494d0b39abfc7a958fcc876f706271f8b909/go.mod).
For that version, download the upstream default and run the
[profile generator](../scripts/worker-profile.sh). It verifies the
input checksum. Keep both files outside the checkout. The commands
require Linux, curl, jq, GNU coreutils and Docker with the local volume
driver. Run them from the checkout root.

```sh
set -eu
profiles=$(mktemp -d)
curl -fSsL https://raw.githubusercontent.com/moby/profiles/4b8214fc4971e06172938a1f1554ccff6647ee80/seccomp/default.json \
  -o "$profiles/default.json"
export WORKER_SECCOMP_PROFILE="$profiles/worker.json"
sh scripts/worker-profile.sh "$profiles/default.json" > "$WORKER_SECCOMP_PROFILE"
docker build -t brain-host .
sh tests/worker-boundary.sh brain-host
```

For another Docker version, review its own upstream default and the
differences before updating the generator. Repeat qualification after
changing the kernel, Docker, filesystem, image or host security policy.
Keep a qualified file at a stable, administrator-controlled path outside
the brain. Set `WORKER_SECCOMP_PROFILE` to that absolute path in the
[Compose settings](setup.md#prerequisites-for-compose). Recheck
[PDF rendering](setup.md#pdf-and-png-rendering) with the same profile.

## What changes

The app and its workers use UID/GID 10001 with all Docker capabilities
dropped. The profile permits the user namespace and mount operations
needed by the [published launcher](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#running-the-server-in-a-docker-container).
This exposes additional kernel operations to every process in the app
container. It also permits `chroot` for Chromium's sandbox setup. The
upstream `clone3` error rule stays in place. Never grant `SYS_ADMIN`,
run a privileged app or disable the syscall filter.

`systempaths=unconfined` removes Docker's covers over paths including
`/proc/kcore`, `/proc/keys` and `/sys/firmware`. It also removes read-only
mounts over `/proc/sys` and `/proc/sysrq-trigger`. Container root could
write system settings. Keep the app non-root. Workers still mount a
fresh procfs in their own PID namespace. AppArmor can independently refuse
mounts and namespace setup. Qualify its policy separately on the target
host. Keep the service offline if any required step fails.

## Interpret the results

The [test](../tests/worker-boundary.sh) runs the installed strict and
governed probes on the mounted fixture, then launches a governed worker.
The worker must exchange data over standard input, output and error,
have no extra open descriptors, read and write private scratch and write
an ordinary note. It must fail to change a policy or add a policy file.
The parent checks the original bytes and directory contents.

Three further containers each omit one requirement. Each must fail the
package check with the corresponding diagnostic before launching a writer.
A missing refusal leaves that host unqualified.

| Diagnostic | What to check |
| --- | --- |
| `bubblewrap is missing`, missing `nsenter` or `mkfifo` | Rebuild with bubblewrap, util-linux and coreutils on the app's PATH. Namespace entry also needs `setns`. |
| `No permissions to create a new namespace` | Check unprivileged user namespaces and the app profile's `clone`, `unshare`, `mount` and `umount2` rules. This is the default-profile control. |
| `pivot_root: Operation not permitted` | Confirm that Compose loaded the reviewed profile with `pivot_root` allowed. |
| `the kernel refused the worker a fresh /proc` | Check the parent procfs masks and the app's `systempaths=unconfined` setting. Review its cost above first. |

For the strict payload and chat gate, also run the [native fixture](native-store.md#disposable-native-test)
and [managed controls](native-store.md#managed-startup-controls). The
direct strict probe checks package sentinels. The separate strict worker
uses a native checkpoint to test hard links and scratch aliases.

## Measured limits

Both hosts used Bun 1.4.2, bubblewrap 0.12.0, util-linux 2.41.5,
coreutils 9.7, host runtime, adapters and content CLI 0.45.1, Claude
Agent SDK 0.3.293, Claude Code 2.1.293 and pi coding agent 1.8.0.
The app ran as 10001:10001 with all capabilities dropped. Both Docker
engines reported seccomp and cgroup namespaces. AppArmor remains
unmeasured. These tests cover the worker boundary only. They do not
establish adapter containment, separate worker identities or a usable host.

### Linux

The x86-64 guest ran Alpine 3.22 with kernel `6.12.121-0-virt`,
Docker 29.10.1, Compose 5.3.1 and btrfs-progs 6.14. The guest had no
network adapter. The direct fixture and app state used ext4. Each managed
run used a fresh 4 GiB Btrfs device with discard off, a 16 MiB recovery
reserve and bind mounts for the store, socket and state. The app joined
the manager's PID namespace. The positive profile used the generated
seccomp file and `systempaths=unconfined`.

The direct probes and governed worker passed. On managed storage, strict
writes to the note, policy and both aliases failed. The governed worker
could change the note but could neither edit the policy nor add a file
beside it. The parent verified policy bytes and directory membership.
Both workers passed the stream, descriptor and scratch checks.

The direct controls refused namespace creation, `pivot_root` and fresh
procfs respectively. Managed startup stopped at namespace entry with the
default profile and at root setup without `pivot_root`. With masked procfs
the server started but reported the worker unavailable. An authenticated
chat request repeated the fresh procfs refusal before a writer started,
without opening a transcript, creating a session, recording chat activity
or contacting the loopback model. In the positive container, restoring
bubblewrap lookup after a simulated failure let the next request finish
on the same server.

Worker CPU, PID and memory cgroup limits were unenforced on this guest.
Repeat the tests on the intended host before enabling writers.

### WSL2

Docker Desktop 29.10.1 on x86-64 kernel
`6.18.58.1-microsoft-standard-WSL2` used Docker local volumes for Btrfs
content and ext4 state. The positive checks passed. The default profile
and missing `pivot_root` controls produced the expected refusals. With
masked procfs the direct probe still passed and the managed app reported
the worker available. Both negative checks failed. This configuration
remains unqualified.

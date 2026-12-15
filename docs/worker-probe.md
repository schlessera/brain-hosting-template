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

### Measured limits

Docker Desktop 29.10.1 on x86-64 WSL2 kernel
`6.18.58.1-microsoft-standard-WSL2` reported seccomp and cgroup
namespaces, without AppArmor. The fixture volume reported filesystem
magic `0xef53`. The image used Bun 1.4.2, bubblewrap 0.12.0, util-linux
2.41.5, coreutils 9.7, host runtime and both adapters 0.45.1, Claude
Agent SDK 0.3.293, Claude Code 2.1.293 and pi coding agent 1.8.0.

Both probes and the governed worker passed. Docker's default profile and
the missing `pivot_root` rule produced the expected refusals. The masked
procfs control **failed** because the probe still succeeded. This WSL2
configuration remains unqualified. AppArmor was unmeasured.

The strict probe exercises package sentinels. A separate strict worker
with hard links and scratch aliases requires a native manager checkpoint
on a [disposable managed store](native-store.md#disposable-native-test).
On this same host, with Docker local volumes for Btrfs content and ext4
state, the [managed startup controls](native-store.md#managed-startup-controls)
refused the default profile at namespace entry and the missing `pivot_root`
rule at root setup. Both stopped during CLI version detection before the app
database opened. With masked procfs the app booted, failing that control.

The separate chat test simulated a missing bubblewrap lookup after boot.
It refused the request before starting a writer, then admitted the next
request after lookup was restored. Neither this test nor the direct probe
establishes adapter containment, separate worker identities or a usable host.

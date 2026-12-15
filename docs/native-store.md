# Set up the native store

Start on an isolated Linux Docker host with disposable data. Keep the app
and proxy offline until [worker](worker-probe.md) and
[host qualification](hosting-requirements.md#qualification-shutdown-and-recovery)
pass on the target. An unsupported filesystem, user namespace, device or
security policy is a reason to stop. There is no copy fallback.

## Prepare the store as administrator

Use a dedicated fixed-size device. Verify its identity, ownership, size,
existing signatures and mount users independently. Only on a confirmed
empty, disposable device, create a single-device Btrfs filesystem with
`mkfs.btrfs -K` (skip discard). Never force formatting. The services do
not format, resize or migrate anything.

For an existing brain, first follow the [backup and stopped import
procedure](hosting-requirements.md#before-changing-an-existing-installation).
Keep writers stopped. Use a fresh target and preserve the original.
Keep an independent cold backup of content, configuration, app state,
history and manager metadata. Test restoring them together before cutover.

Set the following in a private [Compose environment](setup.md#files-you-control).
Use absolute canonical paths with root-owned ancestors protected against
group and other writes. Export the same values for shell commands. Compose
reads `.env` automatically, the shell does not.

| Setting | Preparation |
| --- | --- |
| `STORE_DEVICE` | Actual sole block device. Check its identity again after reboot. |
| `STORE_DIRECTORY` | Empty root-owned mount point. Mount the top-level tree read-write with `subvolid=5,nosuid,nodev,nodiscard`. Leave quotas off. Verify the mounted root is owned by root and mode 0755. |
| `SOCKET_DIRECTORY` | Dedicated directory outside the store, root:10001 mode 0710. Recreate it before startup if on volatile storage. |
| `MANAGER_CONFIG` | Copy the [JSON example](../config/native-store.example.json) outside the checkout and store. Use root:root mode 0600. |
| `NATIVE_MANAGER_CONTAINER` | Unique stable container name for the app to join. |
| `STATE_DIRECTORY` | Private [app state on a separate filesystem or subvolume](hosting-requirements.md#private-app-state). |

For loop storage, use a dedicated root-only parent and fully allocate
the entire backing file before attaching it. Check the actual allocated
blocks, link count, ownership, offset and size limit against the
[loop requirements](hosting-requirements.md#before-changing-an-existing-installation).
A sparse file can have the right length and run out of space early. Exclude
the store from trim. Set `STORE_BACKING_FILE` to the exact absolute backing
path reported by the kernel. Keep this path separate from all image and
service paths. The loop override binds the same file there read-only for
manager identity checks. Never expose it or any alias to the app.

Check the mount source, options, tree ID and size before creating anything.

```sh
findmnt --mountpoint "$STORE_DIRECTORY" -o TARGET,SOURCE,FSTYPE,OPTIONS
blockdev --getsize64 "$STORE_DEVICE"
btrfs filesystem show --raw "$STORE_DIRECTORY"
btrfs subvolume list "$STORE_DIRECTORY"
```

On the verified fresh mount only, create the single writable live brain.

```sh
btrfs subvolume create "$STORE_DIRECTORY/brain" &&
  chown 10001:10001 "$STORE_DIRECTORY/brain"
btrfs subvolume show "$STORE_DIRECTORY/brain"
```

Populate it as the content owner. Prepare the protected Git directories
before the first checkpoint. Allow no nested mounts or subvolumes inside
the brain. Keep the manager's sibling `.brain-native` directory private.

Complete the [manager fields](hosting-requirements.md#configure-and-start-the-released-services)
in the copied JSON. Use the filesystem UUID in lowercase with hyphens for
`fsid` and the live subvolume UUID in lowercase without hyphens for
`brainUuid`. Set `capacityBytes` to the exact device length and choose a
positive, smaller `recoveryReserveBytes` in multiples of 4096. The example
intentionally fails until filled in. Leave the in-container paths and IDs
unchanged. Match staging to the app (the example uses 256 MiB times three).
Budget for live content, temporary checkpoints, metadata and recovery.
The [10 GiB retained history and separate staging, turn-temp and runtime
limits](hosting-requirements.md#three-different-capacity-domains) have
different accounting. Checkpoints do not accumulate as monthly backups.

## Start and stop in order

Build from a trusted checkout. The [manager](../compose.manager.yaml) runs
as root in the initial user namespace with mount authority, a fixed device,
no network and no app environment file. Treat it as trusted host code.
Staged maintenance enters a manager-created mount namespace. Docker's default
path masks there can prevent bubblewrap from setting the namespace-local
user limit even when the app has its own profile. Both services use
`systempaths=unconfined`. This [exposes kernel paths](worker-probe.md#what-changes)
and gives the root manager potential write access to system settings under
`/proc/sys` even with a read-only container filesystem. Review host policy
before use. Keep the app at UID 10001 with all capabilities dropped.

For managed source or worktrees, first prepare
[a second volume for code](hosting-requirements.md#a-second-volume-for-code).
Include its overrides on all commands below. Omit them for the default host.

From the checkout, add `-f compose.loop.yaml` **after** the manager file
on every storage command for a loop device. Keep storage in its own project.

```sh
docker compose -p brain-storage -f compose.manager.yaml config --quiet
docker compose -p brain-storage -f compose.manager.yaml up -d --build
docker compose -p brain-storage -f compose.manager.yaml logs manager
```

Require a running container, a fresh `Native brain storage is ready.` and
a socket owned by root:10001 mode 0660. After [building the app image](setup.md),
check readiness independently as the app user.

```sh
docker run --rm --pull never --network none --cap-drop ALL --user 10001:10001 \
  --mount "type=bind,source=$SOCKET_DIRECTORY,target=/run/brain-native,readonly" \
  --entrypoint bun brain-host --no-env-file -e '
    import { createNativeBrainManagerClient } from "@schlessera/brain-host-runtime/internal";
    const manager = createNativeBrainManagerClient({socketPath: process.env.BRAIN_UI_NATIVE_BRAIN_SOCKET});
    console.log(await manager.ready())'
```

Compare both UUIDs, capacity and allocated reserve with the chosen values.
Stop on any recovery warning. After disposable tests and host preparation,
start only the app with `docker compose up -d --build app`. Verify ordinary
and governed status before enabling the proxy or writers. A healthy liveness
endpoint alone misses a refused maintenance worker.

Stop external writers and drain work, run `docker compose down`, verify
app exit and cleanup, then run `docker compose -p brain-storage -f compose.manager.yaml down`.
Recreate the app after manager replacement so it joins the current PID
namespace. Preserve both ledgers and all owned checkpoints on failure.
Follow [recovery and rollback](hosting-requirements.md#qualification-shutdown-and-recovery)
before changing images or restoring data.

## Disposable native test

Use a separate, fresh store and manager with no real content or credentials.
Export a fresh `STATE_DIRECTORY` on the chosen private filesystem with only
an empty `home` directory. Both must be owned by 10001:10001 with mode 0700.
Do not start the app service. In an empty staging directory outside both
repositories, as an unprivileged user on the target platform with Bun 1.4.2,
prepare a fictional content install. Only dependency preparation needs the
registry. Save the lockfile to repeat the frozen install.

```sh
printf '%s\n' '{"private":true,"dependencies":{"@schlessera/brain":"0.45.1"}}' > package.json
printf '%s\n' '{}' > brain.config.json
bun install --ignore-scripts
bun install --frozen-lockfile --ignore-scripts
```

Copy just those two files, `bun.lock` and `node_modules` into the empty
live brain as UID 10001, preserving links. Export `BRAIN_UUID` from the
disposable subvolume identity you recorded (32 lowercase hex digits).
Use the [worker profile](worker-probe.md#prepare-the-profile) and the
matching built image. Run once from the host checkout.

```sh
docker run --rm --pull never -i --network none --cap-drop ALL --user 10001:10001 \
  --security-opt "seccomp=$WORKER_SECCOMP_PROFILE" --security-opt systempaths=unconfined \
  --pid "container:$NATIVE_MANAGER_CONTAINER" \
  --mount "type=bind,source=$STORE_DIRECTORY,target=/store" \
  --mount "type=bind,source=$SOCKET_DIRECTORY,target=/run/brain-native,readonly" \
  --mount "type=bind,source=$STATE_DIRECTORY,target=/state" \
  --workdir /opt/host/bin brain-host bun --no-env-file - \
  --disposable-store "$BRAIN_UUID" < tests/native-store.ts
```

To test the optional pool, use a fresh disposable pool and export its
filesystem UUID as `POOL_FSID`. Add both of these Docker options before
`--workdir` in the command above.

```sh
  --mount "type=bind,source=$POOL_DIRECTORY,target=/reference-pool" \
  --tmpfs /ithaca:uid=10001,gid=10001,mode=0700 \
```

Add `--disposable-pool "$POOL_FSID"` after `"$BRAIN_UUID"` before the
input redirect. This run creates a fictional local Git repository on
tmpfs, grants the owner access and
requests the main branch through the Pi reference tool. Require
`Reference pool qualified` and `Sealed reference source acquired` with
the expected commit. The pool retains test data. Discard only the verified
disposable resources after shutdown.

Before normal startup, the [test](../tests/native-store.ts) launches the
server entry with a database or private path inside the brain and with a
symlink loop that prevents verification. Require all three
`Boot refusal passed` lines. Each checks the [private report](troubleshooting.md#private-state-refused-at-startup)
and logged diagnostic. On Linux with Bun and strace, also run
`sh tests/boot-report.sh` from the checkout to check that the standalone
reporter never accesses the fixture state or opens a listener.

The test runs the app and a fictional model
endpoint on loopback inside the network-isolated container. It logs in
with an ephemeral owner password. For one chat request it simulates a
missing `bwrap` by returning no match for that executable in `Bun.which`.
The installed probe must report `bubblewrap is missing` on the socket and
in authenticated status. Require `Turn refused before initialization`.
The test checks for zero backend starts, transcript reads, message sources,
model requests, sessions and turn activity. Scheduled maintenance can
record its own activity.

After restoring the lookup, the test sends a governed Pi turn on the same
server, waits for success and a complete journal, then checks
the app's state boundary, file permissions and
[turn timing revision](hosting-requirements.md#host-build-revision).
Require exit zero, `Turn timing revision` matching the image,
`First governed turn passed boundary`, both worker passes, a native delta
and capacity refusal followed by successful readmission. The test writes
to both disposable directories. Never reuse them as live state.
Verify no remaining test checkpoints, stages or turn trees. Stop and
recreate the manager and check the same identities again.

On that disposable fixture only, stop the manager and confirm the client
refuses the missing socket. Test separate copies of the config one change
at a time. A writable-by-others file, wrong live UUID, mismatched capacity,
zero reserve and a non-Btrfs mount must each refuse startup with the
corresponding diagnostic. Restore the original inputs and repeat readiness.
Remove only the verified disposable resources after shutdown.

### Managed startup controls

Also run the [worker profile checks](worker-probe.md) and repeat the
disposable Docker command above once per row with a fresh seeded store,
manager and state directory each time. Leave the optional pool out.
For the pivot control create a temporary copy of the profile outside the
checkout, using the same filter as the worker test.

```sh
no_pivot=$(mktemp)
jq -e '(.syscalls[] | select(.action == "SCMP_ACT_ALLOW").names) -= ["pivot_root"]' \
  "$WORKER_SECCOMP_PROFILE" > "$no_pivot"
```

| Append after `"$BRAIN_UUID"` | Change to Docker options | Required refusal |
| --- | --- | --- |
| `--expect-refusal default` | Omit only the seccomp option | `nsenter: reassociate to namespaces failed: Operation not permitted` |
| `--expect-refusal pivot` | Replace the seccomp value with `"seccomp=$no_pivot"` | `bwrap: pivot_root: Operation not permitted` |
| `--expect-refusal masked` | Omit only `--security-opt systempaths=unconfined` | `the kernel refused the worker a fresh /proc` at boot and on a chat request |

Require exit zero for each row. For the default and pivot controls, require
`Managed startup refused before app database creation`. The CLI version
probe fails before a listener starts. The app database and turn journal
must be absent. Maintenance and native lease ledgers can already exist.

With masked procfs, the maintenance worker can complete that version check
and the server can start. Require `Managed worker refused at boot` and
`Turn refused before initialization`. The test authenticates on loopback,
checks that ordinary and governed workers are unavailable, then sends a
chat request. The real worker probe must name the missing procfs requirement
again on the socket and in status. The same zero-writer, transcript, session
and activity checks apply. This control keeps bubblewrap lookup intact.
A healthy listener alone cannot establish that workers can run.

Remove the temporary profile and clean up each disposable fixture after shutdown.

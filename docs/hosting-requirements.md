# Hosting requirements and deployment

The [host build](setup.md) pins brain-kit 0.45.1. The
[service instructions](#configure-and-start-the-released-services) use
that release. The earlier 0.43.x notes below explain upgrade requirements
for existing hosts. The [generated-host specification](decisions/generated-host.md)
defines file ownership. Follow the [native-store setup and tests](native-store.md).
[Container qualification](https://github.com/schlessera/brain-hosting-template/issues/13)
remains open. The template is not yet ready for deployment.

0.43.0 requires native storage at hosted app startup, including hosts using
restricted workers. Unsupported storage refuses with setup guidance. There is
no copied-input fallback. The binding public contract is the
[native storage decision](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/docs/decisions/native-brain-storage.md)
and [released package API](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/docs/integration-contract/package-api.md#native-hosted-storage-breaking-host-requirement-1790).

For the current image, see [PDF and PNG rendering](setup.md#pdf-and-png-rendering)
for the `PUPPETEER_EXECUTABLE_PATH` setting and why
`BRAIN_UI_CHROME_NO_SANDBOX` stays unset.

## 0.43.1 Pi patch adoption

The published 0.43.1 patch repairs Pi SDK startup state routing while preserving
the existing native store, worker protections and persisted authentication.
Verify the matching 0.43.1 package identities against the registry before
adopting them. Follow the existing
[dependency-upgrade procedure](decisions/generated-host.md#two-upgrade-procedures):
update the host's matching package versions and lockfile, review the loaded
SDK/runtime identities, then perform a frozen rebuild and qualification.
Keep the separately installed content CLI compatible. An existing qualified
0.43.0 store does not need reprovisioning or a history reset for this patch.

If Pi uses global npm packages, prepare the operator-configured packages in
the selected Pi agent directory, outside the brain, before starting turns.
A settings entry alone does not prove an installed, matching package. Ordinary
workers reuse that directory's prepared `npm/node_modules` tree read-only;
SDK settings, models and login writes use bounded private per-turn state.
Keep the prepared package tree stable while turns initialize. Missing or
mismatched configured packages report a setup error, rather than installing
them during the turn ([backend setup requirement](https://github.com/schlessera/brain-kit/blob/f691c5b62a0ffcca67bedfee0be6557631d0930d/packages/ui-backend-pi/README.md#L295-L301)).
This does not require new plugins or an agent-directory override. Prepare
trusted installed resources through the host's reviewed setup procedure;
do not run repository configuration or package installation from root boot.

## Required topology

Before changing service users, follow the
[identity and ownership migration requirements](worker-identities.md).
Running app and workers as one non-root UID and separating workers onto a
second UID are different transitions. The latter is not delivered by 0.43.1.
Keep the native manager's privilege separate from either change.

Use a qualified Linux x86-64 container host. The native manager runs as root in
the initial user namespace; trusted OverlayFS setup checks that identity.
Use **Bun 1.4.2**, the runtime pinned by the release's
[public native CI](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/.github/workflows/ci.yml),
for this qualified route. A different Bun version needs its own native
readiness/runtime proof; satisfying a package engine range alone does not
establish qualification or a new universal minimum.
Rootless or user-remapped manager containers do not satisfy it. The manager's
mount/device authority stays outside the app and agent. Run the app as a
dedicated non-root user, with no administrative capabilities granted to its
workers. This follows the template's existing
[extraction hardening](https://github.com/schlessera/brain-hosting-template/issues/15)
and [worker qualification](https://github.com/schlessera/brain-hosting-template/issues/13)
requirements. The package also supports qualified UID 0 contexts with a
[standing authority warning](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/docs/hosting/agent-workers.md#running-the-server-as-root);
that warning does not establish this template's non-root separation. Do not
solve a worker refusal by giving the app `CAP_SYS_ADMIN` or making the whole
app privileged.

The manager and app must see **the same PID namespace and the same absolute
managed paths**. The app enters an owned staging keeper's user/mount namespace;
an unrelated container PID namespace cannot resolve that keeper safely.
Sharing a socket volume alone is insufficient. A qualified supervisor can run
the separate manager and unprivileged app in one container/PID namespace;
separate services require an explicitly shared PID namespace and consistent
mounts. Neither topology is certified merely by drawing it in Compose.

| Component | Required access and boundary |
| --- | --- |
| Root-owned manager | One fixed store, actual block device and root-owned configuration. It performs only released checkpoint/staging operations; it accepts no arbitrary command or caller-supplied path. |
| App | Access to the live brain, sealed inputs/staging and manager Unix socket, plus its own persisted authority/history state outside the brain. Configure the manager's fixed `appUid`/`appGid` for the actual application identity. |
| Worker | The package's admitted input/output view and existing masks. No manager socket, private native state, backing file or block device. Read-only mounts alone do not prevent Unix-socket connections. |

`createApp` verifies the live brain's canonical path and native identity and
uses the manager's private paths as worker masks. Keep the socket in a dedicated
protected parent, not inside the brain. Preserve all existing worker/secret
masks; do not replace package masking with an ad hoc read-only bind.

The manager needs trusted root-owned `/usr/bin/btrfs`, `/usr/bin/python3` and
`/usr/bin/fallocate`; staging also uses `/usr/bin/mount`, `/usr/bin/umount`,
`/usr/bin/unshare` and `/usr/bin/setpriv`. The app/worker image needs the released
bubblewrap and util-linux launcher tools, including `nsenter` and `prlimit`,
and the existing FIFO/network tooling. Frozen image builds install these;
boot must not install tools or discover mutable executables from the brain.

Preserve the [released Docker worker requirements](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/docs/hosting/agent-workers.md#running-the-server-in-a-docker-container):
permitted user/PID/mount/IPC/UTS namespaces, the specified namespace seccomp
calls (including `setns`), fresh `/proc`, and qualified LSM rules. On AppArmor
hosts, maintenance's paired namespace restrictions need the permitted
namespace-local `/proc/sys/user/max_user_namespaces` setup as well as mounts
and `pivot_root`. Preserve the other proc/sysctl denies and the worker's
capability drop. Use the actual ordinary **and maintenance/governed** probes;
an unconfined or unenforced local LSM run is not enforced-profile proof.

## Private app state

Set `STATE_DIRECTORY` to a dedicated app-owned directory on a separate
persistent local filesystem, such as ext4, or on a Btrfs subvolume distinct
from the brain. Keep it outside `STORE_DIRECTORY` so mounting the store
does not give the app another path to private files. Use UID/GID 10001
and mode 0700 for the directory and its `home` child. The app binds it
at `/state`. The UI database, journal database, journal object directory
(`/state/brain-ui.db.journal`), quarantine and lease ledger belong here.
Keep private overrides on qualifying storage too. Do not mount any of
this state into the brain or expose it through a worker-visible path or
nested mount.

Hard links cannot cross this boundary. On Linux, brain-kit checks the
[filesystem and mount identities](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/decisions/state-boundary-admission.md#the-rule)
and walks the state directories on initial qualification and when the
layout changes. With a stable boundary, later governed admissions can skip
that walk. Two directory names or bind mounts alone prove nothing. Without
a verified boundary every admission walks the state directories, which
costs more as the journal grows. Synchronous maintenance still walks.
A confirmed exposure can refuse a turn or worker launch.

After a successful governed turn, inspect the signed-in `GET /api/status`
response at `runtime.workerHost.governed.stateBoundary`. Require a populated
`checkedAt` and `mode: "boundary"` for this layout. A missing check or
healthy liveness response cannot establish it. For `mode: "walk"`, read
`reason`. Check for a shared volume, unsupported filesystem such as
container overlay storage, or a mount alias. Inspect the mounts as the
app sees them, including any paths configured outside `/state`. After
correcting the layout, repeat the [disposable test](native-store.md#disposable-native-test)
and check status again. See [moving existing state](upgrading.md#moving-private-state).

## Three different capacity domains

| Domain | What it bounds |
| --- | --- |
| Fixed physical managed store | Live brain, temporary native checkpoints, manager persistence/reserve and filesystem overhead on that device. Anything else placed on the same device also consumes it. The operator explicitly chooses its finite capacity and recovery reserve. |
| 10 GiB logical retained history | Distinct retained changed-file objects, journal metadata and object-write reservations. Shared physical extents do not reduce these logical charges. Keep history/authority storage outside the brain and plan its actual disk placement separately. |
| Worker RAM/tmpfs budgets | Runtime state, turn temp and private staged outputs, each with its existing per-worker allowance and aggregate admission budget. These are separate from disk capacity; admission accounting does not reserve host RAM. |

History is not a monthly allowance or a collection of full-brain snapshots
accumulating each month. Short-lived checkpoints survive only while execution,
observation or recovery owns them; changed eligible versions enter retained
history. Do not interpret the 10 GiB history cap as the total live-brain volume
size, add it automatically to the volume, or assume checkpoints have no cost.
There is no automatic volume growth. No universal volume or reserve size is
provided: choose both from your data, write/concurrency workload, filesystem
overhead and measured recovery needs.

The hosted output-staging default is 256 MiB per operation. Its aggregate
default is that allowance multiplied by `MAX_CONCURRENT_SESSIONS`, unless
`BRAIN_UI_OUTPUT_STAGING_BUDGET_BYTES` is explicit
([released descriptors](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-server/src/config/env.ts#L363-L378)).
Inputs now use native checkpoints; this allowance bounds writable tmpfs
outputs, not complete input copies. Match the manager's staging limits to the
app's actual resolved output limits. See the
[worker budgets](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/docs/hosting/agent-workers.md).

## Before changing an existing installation

Before upgrading, review the [inference relay origins](#inference-relay-origins).
List each trusted custom Claude subscription origin and each custom Pi
origin under its provider. Replace command-sourced Pi keys and headers
with host-managed values, move unsupported logins off the host and check
that Pi's credential files stay outside the brain.

1. Stop cron, autonomous jobs and external writers. Drain and stop the app,
   its workers and observations before stopping the manager. Verify that
   no jobs, database writers or checkpoint readers remain. Verify mount
   cleanup before importing data or changing the live subvolume.
2. **Before the first start of the new release**, take a cold backup of
   Markdown and its Git/config/package files, persisted UI authority/auth
   and history including the [database files](#ui-database-and-journal-files),
   native lease ledgers and manager state. Record image digests, installed
   package/SDK/runtime identities, lockfiles, configuration and mount/ownership
   layout. Keep the backup outside the device being changed and test recovery.
3. Provision/import as an explicit administrator operation. The manager does
   not format a disk, create the live brain, resize a store or migrate notes.
   Never point a formatting command at existing data based on this guide.
   Copy a stopped brain as data, preserving its file/Git metadata and reviewed
   ownership; do not execute its config, hooks or package scripts as host root.
4. Before starting the manager, app or cron, and **before any checkpoint**,
   prepare the imported brain's protected Git directories as described below.

**Prepare protected Git directories before the first checkpoint.**

While all writers remain stopped, inspect the canonical live brain and its
`.git` directory without following symlinks. Require real directories; stop
if `.git` is a symlink, a Git worktree pointer file or another unexpected type.
Inspect `.git/hooks`, `.git/info` and `.git/modules` the same way:

- If a path is already a real directory, preserve its contents, ownership and
  permissions. Do not empty it or recursively change ownership.
- If a path is absent, create only that empty directory with
  `mkdir --mode=0755 -- PATH`, using the reviewed Git metadata owner and group.
  Verify its actual type, ownership and 0755 mode afterward; an active umask
  can reduce the requested mode. Do not use `mkdir -p` to hide parent mistakes.
- If a path is a symlink or any non-directory type, stop and investigate rather
  than replacing it. This step does not execute Git, hooks, config or packages.

Published 0.43.0 can take a
[standalone maintenance checkpoint](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-server/src/brain/host-boundary.ts#L438-L449)
before
[`resolveWorkerProtection` creates absent protected directories](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-sdk/src/server/worker-protection.ts#L39-L75).
An empty directory then appearing in the worker output can be refused as a
protected-input change by the
[native publisher](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-sdk/src/server/worker-native-output.ts#L148-L160).
Prepare all three before the first snapshot; do not rely on a status request
to prepare them. This is an initial-store workaround, not a runtime fix or a
change to protected-path enforcement.

For the selected store, provide one **read-write top-level Btrfs mount** on one
fixed block device, with the live subvolume at `STORE/brain`. The store and its
ancestors are canonical root-owned directories not writable by group/others;
the live brain has the application's required content ownership. Use
`nosuid,nodev,nodiscard`, disable Btrfs qgroups, and allow no child subvolume or
nested mount inside the brain. A directory on another filesystem, a store mounted from a subvolume rather than its top-level tree, or a read-only
live root is unsupported.

Check the actual device length with `blockdev --getsize64 DEVICE`, mount source
and options with `findmnt`, and filesystem/subvolume identities with
`btrfs filesystem show --raw STORE` and `btrfs subvolume show STORE/brain`.
The manager requires `capacityBytes` to equal the actual sole device capacity.
Record the filesystem UUID and the live subvolume UUID; changing the latter is
a new brain identity, not a harmless path rename.

A loop device is supported only with a fixed, root-owned, fully allocated
regular backing file whose length equals capacity, with one hardlink and
protected ancestors. The service verifies its kernel backing device/inode,
allocation, zero offset and no implicit size limit. A sparse image's apparent
length is insufficient. **Disable discard explicitly**: discard can punch
holes in otherwise preallocated backing. `nodiscard` does not prevent an
explicit `fstrim`: exclude this fixed loop-backed store from scheduled and
manual trim as well. Do not resize/autogrow either the device or its backing
after qualification.

Keep the canonical backing file in a dedicated protected root-owned parent
outside the brain; hide that parent and every other backing-file alias from
workers. Verify with an actual worker that neither backing bytes nor the
device/socket/private native paths are readable or reachable. A read-only
regular-file mask alone does not establish backing-file secrecy; the
[known visibility gap](https://github.com/schlessera/brain-kit/issues/1834)
requires careful directory/alias protection and real denial proof.

### UI database and journal files

[Brain-kit 0.44.0](https://github.com/schlessera/brain-kit/blob/a84d9bfbcb4e608b504aa0a9feb1144ad9a0b77e/packages/ui-server/CHANGELOG.md#L242)
moved the turn journal into its own SQLite database. On the first start
across this boundary, the server copies the journal tables and drops the
originals from the UI database. A write by an older process between those
steps can be lost. Keep all other writers stopped through migration.

Persist the whole directory containing the **physical** UI database. If
`DB_PATH` is a symlink, the journal sits beside the resolved file. Include
both databases and any present SQLite sidecars in the same stopped backup,
restore and ownership checks. The table uses the image defaults.

| Database | File | Sidecars when present |
| --- | --- | --- |
| UI (`DB_PATH`) | `/state/brain-ui.db` | `brain-ui.db-wal`, `brain-ui.db-shm` |
| Turn journal (`DB_PATH.journal.db`) | `/state/brain-ui.db.journal.db` | `brain-ui.db.journal.db-wal`, `brain-ui.db.journal.db-shm` |

Keep these files private and writable by the app. Preserve the lease ledger,
retained objects and the rest of the operational state too. A missing
sidecar after a clean stop can be normal. Never mix files from different
recovery points.

The [operational export](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/decisions/journal-database.md#what-we-do)
from `brain-ui-inbox export` folds the journal tables into the exported
database image. Restore it to a fresh destination with no existing journal.
The current server moves the tables out again at startup. An export made
after the upgrade cannot substitute for the pre-upgrade rollback backup.

## Configure and start the released services

The generated image installs `@schlessera/brain-host-runtime@0.45.1`
alongside the other [host packages](../package.json). Since 0.45.0 this
package supplies `brain-native-store`. On 0.43.x and 0.44.x the launcher
came from `@schlessera/brain-ui-sdk`. Keep the SDK for the app. When
upgrading, add the matching host runtime to the host manifest, refresh
the host lockfile and rebuild with a frozen install. Keep the content
install separate.

After [building the image](setup.md#host-build-inputs), check the launcher
without starting a service or attaching storage.

```sh
docker run --rm --pull never --network none --cap-drop ALL \
  --entrypoint /opt/host/node_modules/.bin/brain-native-store brain-host --help
```

Expect exit status zero and `Usage: brain-native-store`. This checks the
installed executable. Storage readiness requires the manager checks below.

The [released launcher](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/packages/host-runtime/src/bin/brain-native-store.ts)
takes one canonical absolute root-owned JSON file, at most 16 KiB. Its file and
ancestors must not be group/other-writable. Keep the file outside the brain and
image secrets outside tracked source. Populate these actual
[configuration fields](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/packages/host-runtime/src/server/native-brain-manager.ts#L76-L97):

| JSON field | Value to supply |
| --- | --- |
| `storePath` | Canonical top-level store mount, for example `/store`; its live root is always `storePath/brain`. |
| `devicePath` | The actual sole fixed block device, not the backing-file pathname. |
| `fsid` | Lowercase hyphenated Btrfs filesystem UUID. |
| `brainUuid` | Live subvolume UUID as 32 lowercase hexadecimal characters, without hyphens. |
| `socketPath` | Absolute Unix socket, for example `/run/brain-native/store.sock`, outside the brain with protected root-owned ancestors. |
| `appUid`, `appGid` | Actual fixed application user/group IDs. The socket is root-owned and group-accessible; this does not grant workers manager access. |
| `capacityBytes` | Operator-chosen positive finite integer equal to the actual device's byte length. |
| `recoveryReserveBytes` | Operator-chosen positive finite multiple of 4096, smaller than capacity. The manager verifies actual emergency-file allocation; its size alone is not a metadata recovery guarantee. |
| `stageAllowanceBytes`, `stageBudgetBytes` | Positive page-aligned integers matching the app's output-staging allowance and aggregate budget; allowance must not exceed budget. Supply these with `appUid` for hosted maintenance/staging. |
| `operationTimeoutMs`, `maxDeltaBytes` | Optional finite positive transport bounds; defaults 30000 ms and 67108864 bytes. Neither is a storage/history quota. |

Start the manager from its immutable host install, as a separately supervised
trusted service, never from the content repository:

```sh
/opt/host/node_modules/.bin/brain-native-store /etc/brain-native-store/config.json
```

This command runs as the trusted manager identity, not the app user. Its
`Native brain storage is ready.` message qualifies the store primitives; it
does not establish the application's complete worker posture.

Use the same absolute store and socket paths in both containers. The
[image](../Dockerfile) sets the first three values. The fourth shows the
[default lease path](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/packages/ui-server/README.md#environment).
Keep any overrides in ignored host configuration.

```sh
BRAIN_PATH=/store/brain
DB_PATH=/state/brain-ui.db
BRAIN_UI_NATIVE_BRAIN_SOCKET=/run/brain-native/store.sock
BRAIN_UI_NATIVE_BRAIN_LEASE_PATH=/state/brain-ui.db.native-leases.sqlite
```

The lease path is persistent and outside the brain, together with its SQLite
companions. It otherwise defaults beside `DB_PATH` and must be explicit for an
ephemeral UI DB. Keep it across restarts so dead-owner checkpoints and stages
can be reconciled. The app rejects mismatched brain paths/identities; do not
reuse a lease ledger for another brain. Preserve separate cron configuration
and the same native manager/lease topology for scheduled maintenance.

Optional `BRAIN_UI_NATIVE_BRAIN_TIMEOUT_MS` and
`BRAIN_UI_NATIVE_BRAIN_DELTA_BYTES` configure the client's transport bounds.
Align them with manager work bounds if changing them. Existing
`BRAIN_UI_OUTPUT_STAGING_BYTES` and `BRAIN_UI_OUTPUT_STAGING_BUDGET_BYTES` select
the app staging limits; these are independent of native disk capacity.
Keep auth enabled and backend ports private behind HTTPS; native storage is
not a replacement for authentication, worker isolation or resource limits.

## Host build revision

The app entrypoint exports `BRAIN_UI_BUILD_REVISION` so the server records
`buildRevision` on turn timings. The default Docker and Compose builds
use a 64-digit SHA-256 digest of the sorted filenames and content hashes
in the [filtered build context](../.dockerignore). This includes local
branding when present. It needs no Git checkout in the image. Two builds
with identical inputs can share this revision even if the image bytes
differ. Record the image digest separately for rollback.

CI also builds with the checked-out host commit as a build argument.
To identify a clean host checkout the same way, run the following from
its root. Use the default digest if local changes or branding distinguish
builds of the same commit.

```sh
docker build --build-arg "BRAIN_UI_BUILD_REVISION=$(git rev-parse HEAD)" -t brain-host .
docker run --rm --pull never --network none --cap-drop ALL brain-host printenv BRAIN_UI_BUILD_REVISION
```

Leave this variable out of runtime settings to preserve the image's
identity. A nonempty runtime value takes precedence. The
[server](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/integration-contract/wire.md#L926-L929)
accepts 1–64 ASCII letters, digits or `._+-` and omits invalid revisions.
After a turn, compare the owner's `GET /api/activity/turn-timings/summary`
group with the printed value. This metadata is independent of
`SOURCE_COMMIT` and the public health response.

## A second volume for code

The default host has no reference pool. Leave `referencePool` out of the
manager JSON and use the base Compose files. A default governed turn can
inspect existing checkouts under the brain's `workspaces/` read-only. It
cannot acquire managed reference source or request managed worktrees.
Enabling the pool does not move existing checkouts.

Opt in when you need sealed, read-only source or writable managed worktrees
on demand. The operator chooses the device and storage budget. Compose
does not format a device or allocate a pool automatically. The brain store
must keep quotas off and the pool needs simple quotas, which apply to a
whole filesystem. Use a second single-device Btrfs filesystem with a
different filesystem UUID. Never put a child subvolume or nested mount in
the brain. Keep the pool, brain store, socket and app state paths separate.

### Provision the pool

Drain and stop existing writers, app and manager in
[shutdown order](native-store.md#start-and-stop-in-order). Back up the
stopped installation first. Put these absolute paths in the private
[Compose environment](setup.md#files-you-control) and export them for
shell commands.

- `POOL_DEVICE` is a fixed plain disk or partition, or a separate fixed
  loop device. Use the exact block-device path reported as the Btrfs
  mount source, including inside the manager. Avoid device aliases.
- `POOL_DIRECTORY` is a dedicated empty root-owned mount point outside
  the brain store. Use canonical paths with root-owned ancestors protected
  from group and other writes. The mounted root should be root:root 0755.
- For a loop, set `POOL_BACKING_FILE` to the exact kernel-reported path.
  Use a private root-owned file, mode 0600, one link, fully allocated to
  the entire device length, with zero offset and no size limit. Keep it
  outside both Btrfs filesystems. It may share the underlying disk with
  the brain image. Exclude both images from trim and recheck allocation
  and device identity on every start.

Independently verify size, device identity, existing signatures and users.
**Only on a confirmed empty disposable device**, create Btrfs with
`mkfs.btrfs -K "$POOL_DEVICE"`. Never force formatting. As administrator,
mount the top-level tree once and check its source, UUID, options and tree
ID. Stop on a mismatch. Do not enable `user_subvol_rm_allowed`, quota
override or synchronous discard.

```sh
mount -t btrfs -o rw,subvolid=5,nosuid,nodev,nodiscard "$POOL_DEVICE" "$POOL_DIRECTORY"
findmnt --mountpoint "$POOL_DIRECTORY" -o TARGET,SOURCE,FSTYPE,OPTIONS
btrfs filesystem show --raw "$POOL_DIRECTORY"
btrfs inspect-internal rootid "$POOL_DIRECTORY"
```

Expect one device, tree ID 5 and no other mounts of the pool. On this
fresh empty filesystem **before creating any content**, enable simple
quotas once. Set `POOL_FSID` to its lowercase hyphenated UUID.

```sh
btrfs quota enable --simple "$POOL_DIRECTORY"
cat "/sys/fs/btrfs/$POOL_FSID/qgroups/mode"
```

Require `squota`. Use a kernel and btrfs-progs supporting simple quotas.
Full quotas cannot substitute. Leave managed roots and quota groups to
the manager. Arrange the same mount before service start after reboot.

### Size and configure the pool

Add this member alongside `brainUuid` in the protected
[manager JSON](#configure-and-start-the-released-services). Replace both
placeholders with literal values. The numbers illustrate a small disposable
test on a 2 GiB device. Choose production values from measured workloads.

```json
{
  "referencePool": {
    "storePath": "/reference-pool",
    "devicePath": "<POOL_DEVICE>",
    "fsid": "<POOL_FSID>",
    "combinedLimitBytes": 268435456,
    "operationLimitBytes": 33554432,
    "emergencyBytes": 4194304,
    "physicalFloorBytes": 67108864
  }
}
```

Use positive integer multiples of 4096 for every byte value.

| Field | How to choose it |
| --- | --- |
| `combinedLimitBytes` | Allow for all retained sources, worktrees, reservations, staging, global metadata and profile replication. Defaults to 10 GiB. |
| `operationLimitBytes` | Budget for the largest individual operation including Git objects, checkout and metadata. At most the combined allowance. Defaults to 2 GiB. |
| `emergencyBytes` | Required pool-local allocation for recording recovery under space pressure. Keep it outside the combined budget and size it to tested recovery needs. |
| `physicalFloorBytes` | Required free-space floor for the physical backing when reserving sparse growth. Protect enough for other users and recovery. Supply it even for a dedicated device. |

Provide at least the combined allowance plus the emergency allocation,
with extra room for filesystem allocation overhead. Account for pending
reservations and space still held by snapshots. Check actual availability
after admission. The optional `maxIdentities` bounds retained identities
(default 4096, range 1–65536).

These overrides assume dedicated or fully allocated storage. A sparse
pool image needs a separate design with a writable, root-protected
`headroomLedgerPath` on its backing filesystem shared by all consumers
and asynchronous discard for reclamation. See the
[accounting and recovery rules](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/decisions/reference-pool-accounting.md).

### Start and verify

Keep both projects separate. Use the following file sets on every
command, including shutdown. For loop devices append `-f compose.loop.yaml`
for the brain and `-f compose.pool.loop.yaml` for the pool to the **manager**
file list before the command. Only the manager gets devices and backing
files. Both services need the same read-write mount at `/reference-pool`.

```sh
docker compose -p brain-storage -f compose.manager.yaml -f compose.pool.manager.yaml config --quiet
docker compose -p brain-storage -f compose.manager.yaml -f compose.pool.manager.yaml up -d --build
docker compose -f compose.yaml -f compose.pool.yaml config --quiet
```

Run the [manager readiness check](native-store.md#start-and-stop-in-order)
with the additional line `console.log(await manager.poolStatus())` inside
the Bun script. Require the expected `fsid`, `qualified: true`, `refusal: null`
and enough `accounting.availableBytes`. A ready brain alone does not prove
pool admission. With no pool configured this call reports
`No reference pool volume is configured`. Preserve the pool and its
metadata on refusal. Inspect the reported cause before admitting work.

After [disposable qualification](native-store.md#disposable-native-test),
start the app with `docker compose -f compose.yaml -f compose.pool.yaml up -d --build app`.
A turn can ask `reference_source` for a repository and branch or tag.
Private sources also require a live owner grant covering that repository
for the requesting principal. Verify the returned commit and freshness.
Keep the pool and its manager records together in stopped backups.

## Inference relay origins

On this 0.45.1 host, governed and strict Claude and Pi turns use the host
inference relay. The host keeps the inference credential and the worker
gets a placeholder. Managed native storage is required.

For a custom gateway, first verify who operates it and whether you trust
it with the relevant login or key. Put only approved origins in the app's
private `config/local.env`. Compose reads this file in raw mode, so omit
quotes. Use the exact scheme, hostname and port, without a path, wildcard,
query or fragment. These fictional entries illustrate the syntax.

```dotenv
BRAIN_UI_CLAUDE_OAUTH_ORIGINS=https://gateway.ithaca.invalid,https://pylos.ithaca.invalid:8443
BRAIN_UI_PI_CREDENTIAL_ORIGINS=anthropic=https://gateway.ithaca.invalid;openai-codex=https://codex.ithaca.invalid
```

**[Claude subscription](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#L1690-L1699).**
The relay uses the selected `BRAIN_UI_CLAUDE_PROFILES` profile's `baseUrl`,
then the server's `ANTHROPIC_BASE_URL` if unset, and finally the default
`https://api.anthropic.com`. Only that default origin is implicit. List
each additional subscription origin in `BRAIN_UI_CLAUDE_OAUTH_ORIGINS`,
separated by commas. An unlisted destination stops the turn before the
host reads the login or sends the prompt.

**[Claude API-key profiles](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#L1710-L1716).**
No origin listing is needed. The same profile declaration selects the
key and its route. The relay sends that key only there. Project settings
that change the route cause the turn to be refused.

**[Pi logins and API keys](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#L1701-L1708).**
Each provider's built-in model origins already qualify. If `models.json`
points a provider elsewhere, add the origin for that provider in
`BRAIN_UI_PI_CREDENTIAL_ORIGINS`. Use `provider=origin[,origin];provider=origin`
with commas between origins and semicolons between providers. An unlisted
destination stops that turn before the host reads the credential. A
[malformed entry](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/packages/ui-backend-pi/README.md#L535)
blocks **every** relayed Pi turn.

The [Pi relay](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#L1663-L1675)
carries API keys for Anthropic Messages and OpenAI-compatible Chat
Completions and Responses models. It also carries the `anthropic` and
`openai-codex` logins. It refuses other APIs, other
logins such as GitHub Copilot, provider-defined login implementations
and keys or headers that run a command (`!command`) before worker startup.
Keep Pi's files outside the brain. The [host checks](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/packages/ui-backend-pi/src/host-inference.ts#L437-L469)
also refuse `auth.json` linked into the brain and a linked `models.json`
containing a literal credential.

These lists grant permission to receive credentials. They do not select
an endpoint or grant access to [provider folders](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#L1718-L1727).

## Qualification, shutdown and recovery

Start the manager first, then the unprivileged app using package `createApp`.
Wait for manager readiness, await app startup and open its listener before
starting separate cron module discovery. Initial app qualification and cron
discovery share maintenance reservations; starting them concurrently can leave
the initial governed posture unavailable. Manager readiness alone is not the
signal to start discovery.

For an independently supervised cron process, wait with a bounded deadline on
`http://127.0.0.1:PORT/api/health` in the app's network namespace, using its
configured port. Require HTTP
200 and JSON `status: "healthy"`; send no auth and accept no redirects. On
timeout or refusal, preserve diagnostics and leave discovery stopped. The
[released composition](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-server/README.md#L19-L36)
opens the listener after awaited `createApp`, which
[awaits initial boundary preparation](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-server/src/app.ts#L380-L381).
The [public health route](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/packages/ui-server/src/routes/health.ts#L13-L36)
checks app/database liveness; it does **not** prove governed availability.
Keep the separate status and execution qualification below.

Do not run repository configuration, Git hooks, a content CLI or `bun install`
from the root boot/supervisor path. Content-executing maintenance belongs in
the package's admitted workers, after native and worker qualification. A
previous image's boot-time sync script is not made safe by adding a socket.

Before enabling writers, inspect startup diagnostics and the authenticated
status/UI host requirements. Require healthy ordinary and governed/maintenance
postures, with the expected non-root application identity, selected runtime
versions and limits. Verify first and warm turn completion, an actual indexed
write, cancellation, cleanup, restart and an unavailable/mismatched-store
refusal without provider keys in a disposable Odysseus fixture. Do not accept
a strict fallback or a warning as proof that the requested governed mode ran.

The upstream [native hosted fixture](https://github.com/schlessera/brain-kit/blob/5dc2595ca07042f2e2024c95bbc361f31637559f/scripts/native-proof/README.md)
and `bun scripts/prove-native-host.ts` in that released source checkout provide
keyless package evidence with recorded environment/LSM identity. Their own
disposable image and fixture are not proof of a generated or locally changed
host image. The template's native/container tasks require that additional
clean-room proof before claiming supported deployment.

Wire termination so the app stops accepting work, cancels and **awaits** its
owned turns/journal/resource cleanup, then stops the manager. Keep the manager
available throughout that drain. Set the outer supervisor/Compose stop grace
from measured cancellation, capture and release times rather than killing the
manager first or assuming a generic short timeout suffices. Abrupt termination
can leave durable unknown outcomes; restarting must reconcile ownership, not
delete every checkpoint or clear ledgers to make startup appear clean.

An absent socket, wrong filesystem/device/UUID, discard or qgroups on the brain store, unsupported
namespace/LSM topology, unallocated backing or exhausted reserve must produce
an explicit refusal. Preserve diagnostics and durable state. Reclaim only
verified eligible owned roots through the released recovery path; do not
blindly remove private directories or another live app's leases. Physical
deletion/reclamation must finish before that space is considered reusable.
Keep independent status/recovery available and increase configured transport
bounds only for a measured work-bound refusal, never as a storage workaround.

### Rolling back

Stop and drain all writers. Save the current state separately, including
lease and manager state, new content and any work since the backup.

**Rolling back from 0.44.0 or later to a release before 0.44.0 requires
the pre-upgrade UI-state backup.** The old server sees migration receipts
for journal tables that [moved out of the UI database](#ui-database-and-journal-files).
It skips creating them and fails when it tries to use them. Restoring the
old image alone leaves that mismatch. Restore the matching stopped state
to a clean location before starting the old server. If the backup is
missing or later writes need reconciliation, leave writers stopped until
you have a tested recovery plan.

Restore the previous image, copied host files, mount topology and
configuration as a reviewed unit. Review content
manifest/lockfile compatibility separately: rolling back an image does not
change the content CLI pin. Do not format the store, change its live UUID or
discard authority/history state as part of an image rollback. Reverting to a
pre-native host requires its own tested storage/configuration migration; it
is not accomplished by removing the new environment names.

# Qualifying the separate worker identity

**Offline candidate only.** The default image and Compose project still use
the [shared-UID extraction](decisions/generated-host.md#hardening-and-clean-room-evidence).
The explicit `worker-identity` build target installs an additional privileged
executable. Keep it off any deployed host until the full clean-room proof
passes, including managed stages and nested PID namespaces.

## Trust boundary

The [historical privilege design](decisions/container-privilege.md) still
sets the numeric identities and private-state boundary. The app runs as
10001:10001. The worker runs as 10002:10002 with supplementary group 10001.
Only the live brain is shared. The extracted host keeps the UI database,
journal, home, credentials and transcripts under private `/state`. Never move
provider credentials into worker-readable storage. The old argv wrapper,
separate kill command, root setup and in-process repository loading sketches
are obsolete. The published package owns the
[coordinator, maintenance workers and recovery budgets](https://github.com/schlessera/brain-kit/blob/ed602da7b2a0789731cadc8cdb85b4a8809ae34c/docs/hosting/agent-workers.md#separate-worker-identity).

The [candidate overlay](../compose.identity.yaml) selects the target and
pins the helper environment. With Docker's non-root user and all other
capabilities dropped, only SETUID, SETGID and KILL are in the bounding set.
Inspect the actual process sets. The entrypoint requires all four active,
permitted, inheritable and ambient capability fields to be zero, exactly those
three bounding bits and the configured helper path. There is no SYS_ADMIN, host PID access, general
root command, host daemon or shared-UID retry. Changing the bounding set
affects other setuid programs too. Audit the entire installed image and
requalify the browser sandbox before considering deployment.

The [setuid entry](../identity/entry.c) accepts the server user and its
parent's local sequenced-packet socket only. Its isolated interpreter runs
one [protocol operation](../identity/helper.py). The launcher checks the
installed coordinator and launch arguments. A short-lived map writer maps
only the two service IDs in a new user namespace for bounded tmpfs creation.
The mount namespace is private. The final worker drop clears server groups,
retains the shared group, sets no-new-privileges, restores parent-death
termination and closes all descriptors except stdio and the two bubblewrap
pipes. The inspector and bounded post-exit reader drop to the worker before
accessing its private files. Root-owned launch records and PID start times
bind signalling and cleanup to the original tree.

A governed launch with provider folders records its own normalized brain
self-bind. After mount acquisition, only the original coordinator can request
that view for the recorded worker. A worker-UID inspector opens a single
directory through the gated worker's root. The coordinator holds the handle
until the server finishes checking the mount, masks and private index. Release
while the handle is held is refused by the installed coordinator.

Only the packaged non-delegated cgroup topology is accepted. Require the
existing rlimits and inspect status for unenforced CPU, memory and PID limits.
Recovery follows verified owned-tree termination and owned I/O cleanup. It
copies observed bytes on a best-effort basis. External handles, mappings or
operations can still mutate a source or delay reclamation after cleanup.
Neither a clean record directory nor an empty process tree proves an atomic
snapshot, complete external-reference accounting or physical reclamation.

## Disposable checks

Build from a clean source tree. Prepare the [reviewed worker profile](worker-probe.md)
first, keeping its path outside the checkout.

```sh
docker build --target worker-identity -t brain-host:identity .
sh tests/identity-migration.sh brain-host:identity
sh tests/identity.sh brain-host:identity
```

The tests use only temporary fixtures and no network. Check the installed
UID and file permissions, real package probes for both profiles, populated
private mounts, post-exit reads, refusal with a live writer or exhausted
recovery budget, release of the recovery reservation, protocol refusals,
cancellation, server loss while the start gate is closed, nested PID
freeze and resume, supervision loss, server death and cleanup. An inability
to create the nested namespace leaves qualification incomplete. Inspect the
effective AppArmor policy and kernel record. Keep the enforcement in place.

The [provider-folder test](../tests/identity-view.sh) can also run separately
with the same image and profile. It injects invalid inputs in throwaway
container layers. Each refusal must precede the payload marker. An unmodified
container must run the masked turn as the worker, see an empty masked folder
and read the exact private index. This checks an ordinary governed launch.
It cannot certify a native stage.

For [managed storage](native-store.md) add `"workerUid": 10002` alongside
`appUid` and `appGid` in the manager's private copy of the example. The
manager requires root in the initial user namespace. Rootless Docker cannot
qualify that service. The helper requires a sealed ticket and verified
mount-only entry for the manager's stage. The ordinary helper mapping does
not confer permission to enter the manager's mount namespace. A refused
`setns` stops the launch. The overlay has no verified route for that entry.
Do not add SYS_ADMIN to the app, enter the keeper's user namespace, replace
a ticket with a PID or fall back to an unverified path. Managed publication,
recovery, budgets and rollback require independent qualification.

## Rehearsing an existing stage-1 volume

Use only stopped, disposable copies. Follow the [drain, backup and rollback
requirements](worker-identities.md#stopped-migration-and-rollback). First
verify manager recovery is clear and all leases and stages have drained.
Stop every writer and the manager. Retain the numeric mode inventory, cold
backup, original image and configuration. Never include a live grant.
Mount only the live brain at `/store/brain` and persistent state at `/state`.
Never point the operation at the managed store root or a manager directory.

Run the image with no network, all capabilities dropped, the default app
user and `--entrypoint python3`. Supply the two mounts using `--mount`
with either named volumes or existing bind directories. After the image
name supply `-I -S /usr/local/lib/brain-identity/migrate.py plan`. Review
every proposed mode change locally, especially shared directories. Re-run
with `apply` and the final digest as two arguments in place of `plan`.
Run the plan again before boot. It must report an already migrated layout.

This transition accepts the existing app-owned layout only. It refuses
foreign owners, nested mounts, ACLs, hard-linked files, unexpected symlinks,
outstanding lease rows and uncheckpointed lease journals. It sets the selected brain root to 2775. Within it, only group-readable
files and group-readable, traversable directories can gain group writes.
Owner-only files and subdirectories stay private. It changes modes without
following links or rewriting file contents. Only relative links within the content dependency tree are allowed.
Refusal or an interrupted change requires inspection before proceeding.
The marker is written after validation. No recursive migration runs at boot.
The migration test starts two new containers for each volume type. In each
one the real governed worker must append to a shared note while the app can
still read its private fixtures. This exercises the worker through the
installed helper. A full application restart and managed storage rollback
remain separate checks.

For a rehearsal rollback, quiesce writers and return the entire disposable
copy to its recorded cold state with the original image, modes and matching
manager settings. Preserve any subsequent work separately.

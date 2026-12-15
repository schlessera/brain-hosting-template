# Updating the host

Follow the [two upgrade procedures](decisions/generated-host.md#two-upgrade-procedures).
Record the old image, state backup, configuration, file revisions and lockfiles
before changing either repository. Preserve ignored files and review changes
to the proxy, image, Compose and entry points separately from package updates.

Keep the published brain packages together. Review the resolved backend SDK,
its optional platform binary and the content CLI's independent SDK resolution.
Refresh each lockfile in its own repository. Rebuild frozen on the target
architecture with Bun 1.4.2 or later. The host uses the SDK's binary and has
no runtime installer. Verify the reported executable version against the
measured version after rebuilding.

When crossing the 0.44.0 [journal split](hosting-requirements.md#ui-database-and-journal-files),
stop all writers and take a cold UI-state backup before the first upgraded
start. [Rolling back](hosting-requirements.md#rolling-back) to an earlier
release requires that backup because the old server expects the journal
tables in the UI database.

Rehearse the upgrade, second boot and rollback on disposable storage before
any cutover. Stop the app before changing the manager. Roll back the image
and matching glue together, rechecking state compatibility and preserving
new content. See [storage recovery](hosting-requirements.md) and
[identity changes](worker-identities.md).

## Moving private state

After a governed turn, check `runtime.workerHost.governed.stateBoundary`
in the authenticated `/api/status` response. If it reports `walk`, review
the reason and [storage layout](hosting-requirements.md#private-app-state)
before deciding to move anything. Compose does not migrate files.

1. Rehearse on disposable storage. Drain all writers and take a verified
   [cold backup](hosting-requirements.md#before-changing-an-existing-installation)
   before moving state. Keep the original and the previous mount settings.
2. While stopped, copy the complete state directory to a fresh private
   directory on the selected filesystem or subvolume. Preserve numeric
   ownership and modes, both [SQLite databases and sidecars](hosting-requirements.md#ui-database-and-journal-files),
   the entire journal object store and the lease ledger. Check any external
   state overrides and confirm the copy matches before switching.
3. Change `STATE_DIRECTORY` in `.env`, keeping the container path `/state`.
   Recreate the app with the manager ready. Check history and recovery
   diagnostics, then verify `boundary` and a populated `checkedAt` after
   a governed turn. Keep other writers paused until verification passes.
   Preserve any new writes before [rolling back](hosting-requirements.md#rolling-back).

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

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/brand/lockup-on-dark.svg">
    <img src=".github/brand/lockup-on-paper.svg" alt="brain-kit" height="48">
  </picture>
</p>

# brain-hosting-template

> **Placeholder.** This repository is not usable yet. It is here so that the
> work of building it has somewhere to live.

This will be the starting point for self-hosting the optional chat UI: a GitHub
template you generate from, ending with a private repository that builds and
runs your own instance.

```sh
gh repo create my-brain-host --template schlessera/brain-hosting-template --private --clone
```

## Why this is separate from `brain-template`

Two repositories, because they answer to different clocks.

- **[brain-template](https://github.com/schlessera/brain-template)** generates
  your *brain*: markdown you own, that only you write to, backed up and synced
  as your content.
- **This** generates your *hosting*: a container, a compose file, a reverse
  proxy. Infrastructure, which arrives by version bump.

Putting a Dockerfile in the repository that holds your notes would tie the two
together and make an infrastructure upgrade a commit in your content history.
`brain-kit`'s roadmap states the rule this follows: **your content repo stays
yours** — the toolchain is delivered by version bump and never merges into it.

Your brain is mounted into the container this repository builds. They meet at
runtime, not in git.

## What the foundation contains

A thin deployment shell over the published `@schlessera/brain-ui-server` and
`@schlessera/brain-ui-react` packages — **no application behaviour of its own**.
Every line of what the chat UI does lives in
[schlessera/brain-kit](https://github.com/schlessera/brain-kit) and arrives from
the registry.

The [build guide](docs/setup.md) describes the client and server entries,
container, Compose, proxy and user-owned settings. Review the
[upgrade boundary](docs/upgrading.md) and [startup checks](docs/troubleshooting.md).
The [native manager](docs/native-store.md), worker profile and full clean-room walkthrough
still require qualification.

## Installed app and sharing

This host pins brain-kit **0.45.1**. The [build](scripts/build.ts) gets
the SVG and ICO favicons, Apple touch icon, install icons and fixed manifest
colors from the installed UI kit. Those exports first shipped in 0.41.0.
Rebuild to pick up updated artwork. Keep your optional display name in
`branding/name.txt` and preserve it when [upgrading](docs/upgrading.md).

On devices with file sharing to installed web apps, you can share GPX, KML
and supported GeoJSON tracks with Brain. The worker keeps the original files
on the device while offline. Reconnect, sign in and review the share before
sending it. Ordinary JSON remains a file. The track format and content
checks arrived in brain-kit 0.40.0.

### On-screen keyboard

The [viewport declaration](index.html) asks supporting Android browsers
to resize the layout when the keyboard opens. This browser feature needs
no additional brain-kit API. This host requires brain-kit
0.45.1. Before deploying, verify on a phone that sheets stay above the
keyboard and the shared row hides after three composer lines and returns
at three. Browsers that ignore the key keep their default keyboard layout.

## Voice notes offline

Load the app online once and let the worker finish installing. A tab that
loses its connection stays open and tries to reconnect. If you open a new
tab offline with the shell still cached, a supported browser offers local
recording, playback and discard. Account work stays locked.

These recordings are unassigned and unencrypted. Anyone using the same
browser profile can play them. After reconnecting, choose Continue, sign
in and decide which recordings to associate with your account. Clearing
site data or browser eviction can lose unsent work.

A first visit offline cannot load the app. You may see the browser's own
offline error. If the worker remains but its cached shell is gone, it can
show a reminder to load online first. See the [browser checks](docs/setup.md#browser-assets).

## Module renderer packs

The [build list](config/renderer-packs.ts) includes
`@schlessera/brain-module-diagrams` by default. Enable diagrams in the
separate brain too. Its `diagram` fences then draw inline and print as
drawings through **Share → Share as PDF**. The browser uses the package's
`/ui` entry. The server registers its `/render` entry before starting the app.

To add a pack, install a compatible published version in the host, update
the lockfile and add a row to `rendererPacks`. Use the module's declared
name, the installed package version and literal imports of its client and
static exports. Only reviewed build inputs may select code. The running
brain identifies active modules and cannot supply an import path.

To remove a pack, remove its row and unused manifest import. Keep an empty
array to ship no module packs. Review any unused dependency before dropping
it. After either change, review the changed inputs in
[the shell guard](scripts/check-shell.ts), update their SHA-256 digests and
rebuild the image. A module still enabled in the brain but omitted from that
build shows its source with “Renderer not bundled.” Its PDF prints the code.

## What it will not contain

- **Application behaviour.** If it is a feature, it belongs in brain-kit.
- **Anybody's deployment specifics.** No hosts, no domains, no identifiers.
- **Your content.** That is `brain-template`, mounted in.

## Composition and upgrades

The [generated-host decision](docs/decisions/generated-host.md) defines the
file inventory, user-owned configuration/branding and separate package versus
copied-file update procedures. It is a specification, not a working setup
walkthrough. The placeholder notice above remains until clean-room proof and
availability are established.

For an existing host adopting the published **brain-kit 0.43.0** packages, read
the [hosting requirements and deployment sequence](docs/hosting-requirements.md).
Hosted startup now requires a qualified, fixed-capacity managed Btrfs store and
its separate root-owned manager. A package upgrade alone does not provision
that service or update copied container files. There is no full-copy fallback.
This guidance does not make the placeholder a runnable generated host.

For the focused **0.43.1 Pi startup patch**, follow the
[package-adoption notes](docs/hosting-requirements.md#0431-pi-patch-adoption).
The existing native-store requirements still apply.

The [first extraction](docs/decisions/generated-host.md#hardening-and-clean-room-evidence)
uses one non-root UID for the app and workers. Only package masks protect
server state from workers. Ownership isolation requires the later
[separate-UID qualification](https://github.com/schlessera/brain-hosting-template/issues/18).

For a standing root-worker warning or a planned user change, read
[worker identities and migration requirements](docs/worker-identities.md).
The [host-uid-migration skill](.agents/skills/host-uid-migration/SKILL.md)
guides a host operator through preparation and qualification. These documents
do not supply separate-UID production helpers.

## Google (Gmail)

A host can connect one Google account and let its chats read and change that
account's Gmail through brain-kit's Google host tools. Setting it up, and what
the host keeps, who receives the mail and what disconnect cannot reach, are in
[brain-kit's Google guide](https://github.com/schlessera/brain-kit/blob/c371e2b2829498c32648163e9e2dc019964069ce/docs/hosting/google.md).

A host that connects Gmail publishes a privacy policy and Google's Limited Use
statement. [`docs/google-privacy.md`](docs/google-privacy.md) is a template for
that page: fill in the placeholders and publish it in the app or on a website
that belongs to your host. It is not legal advice.

## Where the work is tracked

Host/container composition work lives in
[this repository's issues](https://github.com/schlessera/brain-hosting-template/issues).
Package behavior lives in [brain-kit](https://github.com/schlessera/brain-kit/issues).
The [self-hosting epic](https://github.com/schlessera/brain-kit/issues/70) connects
the work; these repositories share the public project roadmap.

## License

MIT

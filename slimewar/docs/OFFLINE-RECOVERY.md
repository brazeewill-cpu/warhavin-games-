# Restoring a missing offline installation

The browser worker maintains one verified game release per installation path.
The APK loads the packaged game from its own asset origin and skips the worker.

## What players can expect

If a browser evicts the offline installation, revisit the game online at its
usual address. Keep the game open during the download. A successful visit can
restore the cache and preserve the current automatic checkpoint and manual
slots. No additional setup is needed when a new verified version is available.

If the host is unreachable, a previous cache can still launch the game.
Missing files require a connection. After the worker has stopped, loss of
both its cache and its separate installation digest prevents a repair.
An ordinary verified update can install the next release. Avoid clearing site
data to fix startup issues. It also removes local saves. Use portable backups
before changing browser profiles or moving to a different address.

## How recovery works

On activation the worker remembers the SHA-256 of the verified inventory for
the current scope and generation. IndexedDB holds one record per scope in
`slimewar-offline-v1`, separate from the gameplay database. A blocked or denied
database leaves normal installation, online play and intact caches usable.

A successful navigation to the scope root or its `index.html` checks the
installed marker in the background. Missing markers trigger one shared
recovery attempt per running worker. It compares the exact offered inventory
against the locally retained digest. A cold worker with no matching digest
skips the download. Even a manifest that matches the changed files on the
server cannot substitute for the installed release.

The repair downloads the full release, verifies every file, then writes the
inventory last. This costs an extra full download after eviction and lets
the player continue online while repair runs. Cache write failures preserve
pre-existing entries. A later online visit can retry. If only one asset is
missing, an ordinary request can refill it against the installed inventory.
All of these checks assume a trusted host, browser and local profile.
The digest detects changes to the expected release. It does not authenticate
the operator of a web server.

## Reproduce the checks

Run `node tests/offline-cache.test.mjs` for in-memory checks with storage
denied. Run `npm run validate` followed by
`CHROMIUM_PATH=/usr/bin/chromium npm run test:expansion-browser` for real
worker restarts. Each browser case uses an isolated test profile.

The Chromium cases compare every cached URL and content hash, both saves,
rejection of changed manifests and damaged files, overlapping launches,
independent installation paths, an interrupted final write and loss of the
local digest. A complete launch test stops the worker again and restores the
paused battle offline. No physical Android acceptance is implied.

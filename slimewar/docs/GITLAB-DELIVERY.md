# Importing the staged rebuild safely

This checkout was initialized locally because authenticated GitLab access was
unavailable. Its history is deliberately independent of the unread remote.
Do not assume pushing its root branch will preserve an existing GitLab project.

The recovery Git bundle includes the fresh commits and binary assets. It can be
cloned offline with the branch recorded in its adjacent manifest:

```sh
git clone --branch rebuild/slimewar /path/to/slimewar-rebuild.bundle recovered-slimewar
cd recovered-slimewar
git fsck --full
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run validate
```

For actual repository integration, use a Git client/workspace already authorized
for `herogames-group/slimewar`. Clone/fetch the real project, inspect its README,
AGENTS instructions, current branch, tracked files and uncommitted work, then
create a dedicated branch based on its actual main. Fetch the bundle as a local
source and cherry-pick/import its reviewed commits. Resolve add/add conflicts
(for example an existing README) without discarding owner content. Preserve the
linked `Game code` file unless inspected requirements justify changing it.

Run verification again after integration, push the review branch with ordinary
Git transport, and open a merge request. Do not force-push, overwrite unseen
files, change project permissions or silently merge into main.

The existing task has already been retargeted to this GitLab project. Its cadence,
timezone and enabled state were retained. GitLab authentication is a separate
technical requirement; a source bundle and a task prompt do not grant it.
No secret values should be placed in source files or chat.

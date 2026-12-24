# Release procedure

1. Merge individually tested fix PRs into `develop`. Keep user issues open
   until their fixes are in a verified published release.
2. Create `release/X.Y.Z` from the exact tested develop commit, review
   `package.json` and `package-lock.json` version agreement, CHANGELOG.md,
   README links and release-description-vX.Y.Z.md (release date, fixes,
   improvements and links to issues).
3. Open and review the release PR to `master`, using a merge commit rather
   than squash/rebase. Require Linux + Windows extension-host tests,
   zero-vulnerability runtime and full development audits, minimum-supported
   VS Code smoke, production build and VSIX content validation. CI uses
   Node.js 24 LTS and installs from the lockfile without lifecycle scripts.
4. After merge, wait for the successful **push** CI on the exact master commit.
   Run the **Publish verified GitHub release** workflow on master, with the
   version, exact master SHA and successful CI run ID. It uses that run's
   already-built and tested VSIX (not a fresh build) and creates an immutable,
   annotated tag and GitHub Release with a VSIX and SHA-256 checksum.
5. Publish the exact same downloaded VSIX via the existing publisher
   `niwciu` on [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage)
   and [Open VSX](https://open-vsx.org/extension/niwciu/stm32-build-analyzer-enhanced).
   Use authenticated publisher interfaces or a secure configured publisher;
   never put tokens in source, command output, issues or shared logs.
   Do not reuse a version for altered package bytes. Verify all publication
   destinations before closing related issues.
6. Merge `master` back into `develop` via a PR. When applicable, integrate
   `develop` into `feature/multi_toolchain` via a separate PR, preserving its
   pre-release version and multi-toolchain functionality, and run CI.
7. Record the CI run, version/tag, asset checksum, publication URLs, and
   synchronized branches in the release PR. Close resolved issues only after
   verified publication. Never force-move a published tag.

If one registry has accepted a release and another fails, retain the exact
archive and retry only the missing publication. Do not silently overwrite
or repackage an existing version.

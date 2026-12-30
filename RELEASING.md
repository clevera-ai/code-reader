# Releasing (Clevera staff)

Customers on `@v1` get a release on their next run. Clevera gives AI passes only to commits that carry a release tag.

1. Merge to `main` through a pull request; **Check** must be green.
2. After a change in `src/read`, `src/update`, `src/notes` or `src/select`, run the replay on a few clones of public repositories with
   some history. It needs no AI and must end with `0 failed`. What a repository is too small for is
   `not applicable`; every situation has to apply in at least one of the clones, and one clone should have a very large file:
   `node dev/replay/replay.ts <clone> <empty folder> history formatting moves numbers effects revert forcePush killed overCap stopped slowAccount outOfTime checkerDown noHalfPrice outages elsewhere everythingAgain --one-in=5`
3. After a change of a prompt or a model, read one real repository with `dev/local.ts` (costs money) and look at the facts.
4. If the version changed, set it in `package.json`. Tag the version, then move `v1` to it:
   `git tag v1.0.1 && git push origin v1.0.1`
   `git tag -f v1 && git push -f origin v1`
5. Start one run in our own test repository and look at the result.

To go back: move `v1` to the previous version's commit. To withdraw a version for everyone, pinned or not: delete its tag;
Clevera refuses it within 10 minutes. Update the actions pinned in `read.yml` by full commit id only.

The notes and checkpoints of earlier versions must stay readable, or every customer pays for a full reading. When their form has to
change, `src/notes/notes.ts` has to go on reading the one before.

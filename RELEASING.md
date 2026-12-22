# Releasing (Clevera staff)

Customers on `@v1` get a release on their next run. Clevera gives AI passes only to commits that carry a release tag.

1. Merge to `main` through a pull request; **Check** must be green.
2. Tag the version, then move `v1` to it:
   `git tag v1.0.1 && git push origin v1.0.1`
   `git tag -f v1 && git push -f origin v1`
3. Start one run in our own test repository and look at the result.

To go back: move `v1` to the previous version's commit. To withdraw a version for everyone, pinned or not: delete its tag;
Clevera refuses it within 10 minutes. Update the actions pinned in `read.yml` by full commit id only.

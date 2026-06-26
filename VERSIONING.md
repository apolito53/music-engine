# Versioning

The canonical project version uses:

```text
v.A.B.C.D
```

Where:

- `A` is the full-release line. Keep this at `0` until the engine is ready to be
  treated as a complete release line.
- `B` is the major version within that release line. Increment it for breaking
  API changes, major architecture changes, or large behavior shifts.
- `C` is the minor version. Increment it for meaningful new capabilities that do
  not break existing integrations.
- `D` is the small-update version. Increment it for fixes, naming cleanup, copy
  tweaks, styling adjustments, and other low-consequence updates.

The current engine version is:

```text
v.0.1.0.0
```

## Commit And Push Habit

After each completed change:

1. Run the relevant verification command.
2. Update the version when the change should be visible in project history.
3. Update `CHANGELOG.md`.
4. Commit with a concise message.
5. Push the branch.

## npm Compatibility

`package.json` keeps the standard npm `version` field SemVer-compatible. The
four-part engine version is stored separately as `engineVersion` and exported
from the package as `ENGINE_VERSION`.


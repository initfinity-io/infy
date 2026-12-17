# @initfinity/catalog

## 0.2.0

### Minor Changes

- 8fc5244: `std.math` gains `floordiv` and the one-input operations `neg`, `abs`, `sqrt`, `floor`, `ceil`, `round`, and `log`. They ignore `b`, and `sqrt` of a negative number or `log` of zero or less fails the node with `domain-error`.

## 0.1.1

### Patch Changes

- Publish every library from the release workflow, so npm trusted publishing is validated for each. No code changes.

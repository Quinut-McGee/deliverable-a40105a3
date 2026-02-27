# NEAR Contract Size Check

A GitHub Action that checks NEAR smart contract WASM sizes during CI/CD. Warns at configurable thresholds, compares with previous builds, and suggests optimizations to stay within NEAR's 4MB contract size limit.

## Quick Start

```yaml
- uses: your-org/near-contract-size-check@v1
  with:
    contract-path: 'target/wasm32-unknown-unknown/release/*.wasm'
```

## Inputs

| Input | Description | Default |
|-------|-------------|---------|
| `contract-path` | Path or glob pattern to WASM file(s) | `target/wasm32-unknown-unknown/release/*.wasm` |
| `build-command` | Optional build command to run first | _(none)_ |
| `max-size` | Maximum contract size in bytes | `4194304` (4 MB) |
| `warn-threshold-pct` | Warning threshold (% of max-size) | `80` |
| `error-threshold-pct` | Error threshold (% of max-size) | `100` |
| `size-tracking-file` | JSON file for tracking size history | `.near-contract-size.json` |

## Outputs

| Output | Description |
|--------|-------------|
| `size-bytes` | Contract size in bytes |
| `size-human` | Human-readable size (e.g., "2.3 MB") |
| `percentage` | Size as percentage of max-size |
| `delta-bytes` | Size change from previous build in bytes |
| `delta-human` | Human-readable size change |
| `status` | Result: `pass`, `warn`, or `fail` |
| `report-json` | Full report as JSON string |

## Usage Examples

### Basic Size Check

```yaml
name: Contract Size Check
on: [push, pull_request]

jobs:
  size-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: your-org/near-contract-size-check@v1
        with:
          contract-path: 'target/wasm32-unknown-unknown/release/my_contract.wasm'
```

### With Build Step

```yaml
- uses: your-org/near-contract-size-check@v1
  with:
    build-command: 'cargo build --target wasm32-unknown-unknown --release'
    contract-path: 'target/wasm32-unknown-unknown/release/*.wasm'
```

### With Delta Tracking

Commit the tracking file to your repo to track size changes over time:

```yaml
- uses: your-org/near-contract-size-check@v1
  id: size-check
  with:
    contract-path: 'target/wasm32-unknown-unknown/release/*.wasm'
    size-tracking-file: '.near-contract-size.json'

- name: Commit size tracking
  if: github.ref == 'refs/heads/main'
  run: |
    git config user.name "github-actions"
    git config user.email "actions@github.com"
    git add .near-contract-size.json
    git diff --cached --quiet || git commit -m "Update contract size tracking"
    git push
```

### Custom Thresholds

```yaml
- uses: your-org/near-contract-size-check@v1
  with:
    contract-path: 'target/wasm32-unknown-unknown/release/*.wasm'
    warn-threshold-pct: '70'
    error-threshold-pct: '90'
    max-size: '4194304'
```

### Monorepo (Multiple Contracts)

The action supports glob patterns and processes all matching WASM files:

```yaml
- uses: your-org/near-contract-size-check@v1
  with:
    contract-path: 'contracts/*/target/wasm32-unknown-unknown/release/*.wasm'
    build-command: 'bash build-all.sh'
```

### Use Outputs in Later Steps

```yaml
- uses: your-org/near-contract-size-check@v1
  id: size-check
  with:
    contract-path: 'target/wasm32-unknown-unknown/release/*.wasm'

- name: Comment on PR
  if: github.event_name == 'pull_request'
  uses: actions/github-script@v7
  with:
    script: |
      const status = '${{ steps.size-check.outputs.status }}';
      const size = '${{ steps.size-check.outputs.size-human }}';
      const delta = '${{ steps.size-check.outputs.delta-human }}';
      const pct = '${{ steps.size-check.outputs.percentage }}';
      await github.rest.issues.createComment({
        owner: context.repo.owner,
        repo: context.repo.repo,
        issue_number: context.issue.number,
        body: `## Contract Size: ${status.toUpperCase()}\n\n` +
              `Size: **${size}** (${pct}% of limit) | Delta: ${delta}`
      });
```

## Optimization Tips

When your contract approaches the size limit, the action provides tiered optimization suggestions:

| Level | When | Examples |
|-------|------|----------|
| **basic** | >= 50% | Enable LTO, strip debug symbols |
| **moderate** | >= 70% | Use wasm-opt, codegen-units=1, audit deps |
| **aggressive** | >= 85% | panic=abort, wasm-strip, split contracts |
| **critical** | >= 95% | Minimal near-sdk features, Borsh over JSON |

## How It Works

1. Optionally runs your build command
2. Finds WASM files matching the `contract-path` glob pattern
3. Measures each file's size and computes percentage of `max-size`
4. Loads previous sizes from `size-tracking-file` to compute deltas
5. Determines status: `pass`, `warn`, or `fail` based on thresholds
6. Generates optimization suggestions for contracts above the warning threshold
7. Writes a markdown summary table to the GitHub Actions step summary
8. Saves current sizes for future comparisons
9. Exits with code 1 if any contract exceeds the error threshold

## License

MIT

# Deliverable: NEAR Contract Size Check — GitHub Action

## Summary

Production-ready GitHub Action that checks NEAR smart contract WASM sizes during CI/CD, warns at configurable thresholds, compares with previous builds, and suggests optimizations.

## Files Included

| File | Description |
|------|-------------|
| `action.yml` | GitHub Action metadata — inputs, outputs, branding |
| `index.js` | Self-contained Node.js action (zero npm dependencies) |
| `README.md` | Full documentation with usage examples |
| `LICENSE` | MIT License |
| `.github/workflows/example.yml` | Example CI workflow |

## Key Features

1. **Size checking** — Measures WASM file sizes against NEAR's 4MB protocol limit
2. **Configurable thresholds** — Warn at 80%, fail at 100% (both customizable)
3. **Delta tracking** — Compares current size against previous builds via JSON tracking file
4. **Multi-contract support** — Glob patterns to check multiple WASM files at once
5. **Optimization suggestions** — Tiered tips (basic/moderate/aggressive/critical) based on current size percentage
6. **Structured output** — `report-json` output with full details for downstream steps
7. **Step summary** — Markdown table rendered in GitHub Actions summary
8. **Zero dependencies** — Uses only Node.js built-ins (fs, path, child_process, os)

## Architecture

- **Runtime:** `node20` (GitHub Actions)
- **Dependencies:** None — GitHub Actions helpers implemented directly via `GITHUB_OUTPUT` and `GITHUB_STEP_SUMMARY` environment files
- **Glob matching:** Custom implementation using `fs.readdirSync` with recursive walk
- **Tracking:** JSON file persisted between runs for delta comparison

## How to Use

1. Copy the action files to a GitHub repository
2. Reference it in your workflow:
   ```yaml
   - uses: your-org/near-contract-size-check@v1
     with:
       build-command: 'cargo build --target wasm32-unknown-unknown --release'
   ```
3. Optionally commit `.near-contract-size.json` to track size changes over time

## Proposal Deliverables Covered

- [x] Size check against NEAR max_contract_size
- [x] Delta comparison with previous builds
- [x] Configurable warning/error thresholds
- [x] Optimization suggestions (WASM bloat patterns, unused exports, debug symbols)
- [x] Structured JSON output (report-json)
- [x] README with usage examples
- [x] MIT License
- [x] Example workflow

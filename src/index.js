// NEAR Contract Size Check — GitHub Action
// Self-contained Node.js action using only built-in modules (no npm dependencies)

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const os = require('os');

// --- GitHub Actions helpers (no @actions/core dependency) ---

function getInput(name) {
  const envKey = 'INPUT_' + name.toUpperCase().replace(/-/g, '_');
  return (process.env[envKey] || '').trim();
}

function setOutput(name, value) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    fs.appendFileSync(outputFile, `${name}=${value}${os.EOL}`);
  }
}

function writeSummary(markdown) {
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    fs.appendFileSync(summaryFile, markdown + os.EOL);
  }
}

function logWarning(msg) {
  console.log(`::warning::${msg}`);
}

function logError(msg) {
  console.log(`::error::${msg}`);
}

// --- Utility functions ---

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const sign = bytes < 0 ? '-' : '';
  const abs = Math.abs(bytes);
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(abs) / Math.log(1024)), units.length - 1);
  const value = abs / Math.pow(1024, i);
  return sign + value.toFixed(i === 0 ? 0 : 2) + ' ' + units[i];
}

function formatDelta(bytes) {
  if (bytes === 0) return 'no change';
  const sign = bytes > 0 ? '+' : '';
  return sign + formatBytes(bytes);
}

// Simple glob matching: supports * and ** patterns
function matchGlob(filePath, pattern) {
  const regexStr = pattern
    .replace(/\\/g, '/')
    .replace(/[.+^${}()|[\]]/g, '\\$&')
    .replace(/\*\*/g, '{{GLOBSTAR}}')
    .replace(/\*/g, '[^/]*')
    .replace(/{{GLOBSTAR}}/g, '.*');
  return new RegExp('^' + regexStr + '$').test(filePath.replace(/\\/g, '/'));
}

// Recursively find files matching a glob pattern
function findWasmFiles(pattern) {
  const results = [];
  const normalizedPattern = pattern.replace(/\\/g, '/');

  // Determine base directory from pattern (everything before first wildcard)
  const parts = normalizedPattern.split('/');
  const baseParts = [];
  for (const part of parts) {
    if (part.includes('*')) break;
    baseParts.push(part);
  }
  const baseDir = baseParts.length > 0 ? baseParts.join('/') : '.';

  if (!fs.existsSync(baseDir)) {
    return results;
  }

  function walk(dir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && matchGlob(fullPath, normalizedPattern)) {
        results.push(fullPath);
      }
    }
  }

  walk(baseDir);
  return results;
}

// Load previous size from tracking file
function loadPreviousSize(trackingFile, contractName) {
  try {
    if (!fs.existsSync(trackingFile)) return null;
    const data = JSON.parse(fs.readFileSync(trackingFile, 'utf8'));
    if (data.contracts && data.contracts[contractName]) {
      return data.contracts[contractName].size;
    }
    // Fallback: top-level size field for single-contract projects
    if (data.size !== undefined) return data.size;
    return null;
  } catch {
    return null;
  }
}

// Save current size to tracking file
function saveCurrentSize(trackingFile, contractName, sizeBytes) {
  let data = { contracts: {} };
  try {
    if (fs.existsSync(trackingFile)) {
      data = JSON.parse(fs.readFileSync(trackingFile, 'utf8'));
      if (!data.contracts) data.contracts = {};
    }
  } catch {
    data = { contracts: {} };
  }
  data.contracts[contractName] = {
    size: sizeBytes,
    updated: new Date().toISOString()
  };
  const dir = path.dirname(trackingFile);
  if (dir && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(trackingFile, JSON.stringify(data, null, 2) + '\n');
}

// Return optimization suggestions based on contract size percentage
function getOptimizations(percentage) {
  const tips = [];

  if (percentage >= 50) {
    tips.push({
      level: 'basic',
      tip: 'Enable LTO and optimize for size in Cargo.toml',
      config: '[profile.release]\nlto = true\nopt-level = "z"'
    });
    tips.push({
      level: 'basic',
      tip: 'Strip debug symbols',
      config: '[profile.release]\nstrip = "symbols"\ndebug = false'
    });
  }

  if (percentage >= 70) {
    tips.push({
      level: 'moderate',
      tip: 'Use wasm-opt to post-process the binary',
      config: 'wasm-opt -Oz contract.wasm -o contract.wasm'
    });
    tips.push({
      level: 'moderate',
      tip: 'Enable codegen-units = 1 for better optimization',
      config: '[profile.release]\ncodegen-units = 1'
    });
    tips.push({
      level: 'moderate',
      tip: 'Audit dependencies — remove unused crates and features',
      config: 'cargo udeps --target wasm32-unknown-unknown'
    });
  }

  if (percentage >= 85) {
    tips.push({
      level: 'aggressive',
      tip: 'Use panic = "abort" to eliminate unwinding code',
      config: '[profile.release]\npanic = "abort"'
    });
    tips.push({
      level: 'aggressive',
      tip: 'Strip names section with wasm-snip or wasm-strip',
      config: 'wasm-strip contract.wasm'
    });
    tips.push({
      level: 'aggressive',
      tip: 'Consider splitting contract logic across multiple contracts',
      config: 'Use cross-contract calls to decompose large monolithic contracts'
    });
  }

  if (percentage >= 95) {
    tips.push({
      level: 'critical',
      tip: 'Use near-sdk with only required features (no default features)',
      config: 'near-sdk = { version = "5.x", default-features = false, features = ["legacy"] }'
    });
    tips.push({
      level: 'critical',
      tip: 'Replace heavy serialization (JSON) with Borsh for internal storage',
      config: '#[near(serializers = [borsh])]'
    });
  }

  return tips;
}

// --- Main action logic ---

function run() {
  // 1. Read inputs
  const contractPath = getInput('contract-path') || 'target/wasm32-unknown-unknown/release/*.wasm';
  const buildCommand = getInput('build-command');
  const maxSize = parseInt(getInput('max-size') || '4194304', 10);
  const warnPct = parseInt(getInput('warn-threshold-pct') || '80', 10);
  const errorPct = parseInt(getInput('error-threshold-pct') || '100', 10);
  const trackingFile = getInput('size-tracking-file') || '.near-contract-size.json';

  console.log(`NEAR Contract Size Check`);
  console.log(`  Max size: ${formatBytes(maxSize)} (${maxSize} bytes)`);
  console.log(`  Warn threshold: ${warnPct}%`);
  console.log(`  Error threshold: ${errorPct}%`);
  console.log(`  Contract path: ${contractPath}`);

  // 2. Run build command if provided
  if (buildCommand) {
    console.log(`\nRunning build command: ${buildCommand}`);
    try {
      execSync(buildCommand, { stdio: 'inherit', timeout: 600000 });
      console.log('Build completed successfully.');
    } catch (err) {
      logError(`Build command failed: ${err.message}`);
      process.exit(1);
    }
  }

  // 3. Find WASM files
  const wasmFiles = findWasmFiles(contractPath);
  if (wasmFiles.length === 0) {
    logError(`No WASM files found matching pattern: ${contractPath}`);
    console.log('\nHint: Make sure to build the contract before running this action, or set the build-command input.');
    process.exit(1);
  }

  console.log(`\nFound ${wasmFiles.length} WASM file(s):`);

  // 4. Process each WASM file
  const reports = [];
  let worstStatus = 'pass';

  for (const wasmFile of wasmFiles) {
    const stat = fs.statSync(wasmFile);
    const sizeBytes = stat.size;
    const sizeHuman = formatBytes(sizeBytes);
    const percentage = (sizeBytes / maxSize) * 100;
    const contractName = path.basename(wasmFile, '.wasm');

    // Load previous size for delta
    const previousSize = loadPreviousSize(trackingFile, contractName);
    const deltaBytes = previousSize !== null ? sizeBytes - previousSize : 0;
    const deltaHuman = previousSize !== null ? formatDelta(deltaBytes) : 'N/A (first run)';

    // Determine status
    let status = 'pass';
    if (percentage >= errorPct) {
      status = 'fail';
    } else if (percentage >= warnPct) {
      status = 'warn';
    }

    // Track worst status
    if (status === 'fail') worstStatus = 'fail';
    else if (status === 'warn' && worstStatus !== 'fail') worstStatus = 'warn';

    // Get optimization tips
    const optimizations = percentage >= warnPct ? getOptimizations(percentage) : [];

    const report = {
      file: wasmFile,
      contract: contractName,
      sizeBytes,
      sizeHuman,
      maxSize,
      percentage: Math.round(percentage * 100) / 100,
      previousSize,
      deltaBytes,
      deltaHuman,
      status,
      optimizations
    };
    reports.push(report);

    // Log status
    const icon = status === 'pass' ? '\u2705' : status === 'warn' ? '\u26A0\uFE0F' : '\u274C';
    console.log(`  ${icon} ${contractName}: ${sizeHuman} (${percentage.toFixed(1)}% of limit) ${deltaHuman}`);

    if (status === 'warn') {
      logWarning(`${contractName}: ${sizeHuman} is ${percentage.toFixed(1)}% of the ${formatBytes(maxSize)} limit`);
    } else if (status === 'fail') {
      logError(`${contractName}: ${sizeHuman} EXCEEDS the ${formatBytes(maxSize)} limit (${percentage.toFixed(1)}%)`);
    }

    // Save current size for future comparisons
    saveCurrentSize(trackingFile, contractName, sizeBytes);
  }

  // 5. Set outputs (use the largest/worst contract for primary outputs)
  const primary = reports.reduce((a, b) => a.percentage > b.percentage ? a : b);

  setOutput('size-bytes', String(primary.sizeBytes));
  setOutput('size-human', primary.sizeHuman);
  setOutput('percentage', String(primary.percentage));
  setOutput('delta-bytes', String(primary.deltaBytes));
  setOutput('delta-human', primary.deltaHuman);
  setOutput('status', worstStatus);
  setOutput('report-json', JSON.stringify(reports));

  // 6. Write step summary
  let summary = '## NEAR Contract Size Check\n\n';
  summary += '| Contract | Size | % of Limit | Delta | Status |\n';
  summary += '|----------|------|-----------|-------|--------|\n';

  for (const r of reports) {
    const icon = r.status === 'pass' ? '\u2705' : r.status === 'warn' ? '\u26A0\uFE0F' : '\u274C';
    summary += `| \`${r.contract}\` | ${r.sizeHuman} | ${r.percentage}% | ${r.deltaHuman} | ${icon} ${r.status} |\n`;
  }

  summary += `\n**Limit:** ${formatBytes(maxSize)} | **Warn at:** ${warnPct}% | **Fail at:** ${errorPct}%\n`;

  // Add optimization tips if any contract triggered them
  const allTips = reports.flatMap(r => r.optimizations);
  if (allTips.length > 0) {
    const uniqueTips = [...new Map(allTips.map(t => [t.tip, t])).values()];
    summary += '\n### Optimization Suggestions\n\n';
    for (const tip of uniqueTips) {
      summary += `- **[${tip.level}]** ${tip.tip}\n`;
      summary += `  \`\`\`\n  ${tip.config}\n  \`\`\`\n`;
    }
  }

  writeSummary(summary);

  // 7. Exit with error if any contract failed
  if (worstStatus === 'fail') {
    console.log('\nContract size check FAILED. One or more contracts exceed the size limit.');
    process.exit(1);
  }

  if (worstStatus === 'warn') {
    console.log('\nContract size check passed with WARNINGS. Consider optimizing before contracts reach the limit.');
  } else {
    console.log('\nContract size check PASSED.');
  }
}

run();

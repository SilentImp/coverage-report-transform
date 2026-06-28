'use strict';
const fs = require('fs').promises;
const path = require('path');
const { readFileSync, existsSync } = require('fs');


const findPackageJson = (startPath, level = 3) => {
  const packageJsonPath = path.join(startPath, 'package.json');

  if (existsSync(packageJsonPath)) {
    const content = readFileSync(packageJsonPath, 'utf8');
    const { name } = JSON.parse(content);
    return name;
  }

  if (level === 0) return null;

  const parentPath = path.dirname(startPath);

  return findPackageJson(parentPath, level - 1);
};

const checkColor = (value, threshold) => {
  if (value >= threshold[0] && value < threshold[1]) {
    return '🟡';
  } else if (value >= threshold[1]) {
    return '🟢';
  } else {
    return '🔴';
  }
}

const METRICS = ['lines', 'statements', 'functions', 'branches'];

// Key a coverage file by its path relative to its root so a current report and a
// baseline report for the same package match even when the baseline lives in a
// separate directory that has no package.json to resolve a name from.
const relativeKey = (root, filename) =>
  path.relative(root, filename).split(path.sep).join('/');

// Inline delta vs the baseline value for a single metric. Returns '' when there
// is no baseline to compare against, so the no-baseline output is unchanged.
const formatDelta = (current, baseline) => {
  if (typeof baseline !== 'number') return '';
  const delta = Math.round((current - baseline) * 100) / 100;
  if (delta > 0) return ` ▲+${delta}`;
  if (delta < 0) return ` 🔻${delta}`;
  return ' ＝';
};

module.exports = async (filenames, thresholds, options = {}) => {
  const { markdownTable } = await import('markdown-table');
  const { baseline = null, currentRoot = '.' } = options;
  const files = new Map();
  const promisesList = filenames.map(async (filename) => {
    const packageName = findPackageJson(path.dirname(filename));
    const content = await fs.readFile(filename, 'utf8');
    const parsedContent = JSON.parse(content);
    files.set(packageName, {
      total: parsedContent.total,
      key: relativeKey(currentRoot, filename),
    });
    return content;
  });
  await Promise.all(promisesList);
  const table = [
    ['Package', 'Lines', 'Statements', 'Functions', 'Branches'],
  ];
  const regressions = [];
  files.forEach(({ total, key }, packageName) => {
    delete total.branchesTrue;
    const baselineTotal = baseline ? baseline.get(key) : null;

    let flag = '🔴';
    const isPassingMinThresholds = METRICS.every(metric => total[metric].pct >= thresholds[0]);
    if (isPassingMinThresholds) {
      flag = '🟡';
    }
    const isPassingMaxThresholds = METRICS.every(metric => total[metric].pct >= thresholds[1]);
    if (isPassingMaxThresholds) {
      flag = '🟢';
    }

    const cell = (metric) => {
      const pct = total[metric].pct;
      const basePct = baselineTotal ? baselineTotal[metric]?.pct : undefined;
      if (typeof basePct === 'number' && pct < basePct) {
        regressions.push({
          package: packageName,
          metric,
          delta: Math.round((pct - basePct) * 100) / 100,
        });
      }
      return `${checkColor(pct, thresholds)} ${pct}%${formatDelta(pct, basePct)}`;
    };

    table.push([
      `${flag} ${packageName}`,
      cell('lines'),
      cell('statements'),
      cell('functions'),
      cell('branches'),
    ]);
  });
  return { report: markdownTable(table), regressions };
};

#! /usr/bin/env node

const fs = require('fs').promises;
const path = require('path');
const { program } = require('commander');
const packageJSON = require("./package.json");
const searchSubFolders = require('./search-sub-folders.js');
const transformJSON = require('./transform-json.js');

program
  .name(packageJSON.name)
  .description(packageJSON.description)
  .version(packageJSON.version)
  .argument('[dir]', 'Root folder to search.', '.')
  .option('-n, --name [name]', 'Name of the file with json coverage report.', 'coverage-summary.json')
  .option('-f, --folders [folders...]', 'Folder to search', ['.'])
  .option('-l, --level [level]', 'Search depth level', 3)
  .option('-o, --only-failed', 'Show only failed suits', false)
  .option('-v, --verbose', 'Output additiona information', false)
  .option('-t, --thresholds [thresholds]', 'Thresholds for the coverage report', [90, 100])
  .option('-b, --baseline [baseline]', 'Directory with baseline (e.g. main) coverage reports to diff against.')
  .option('--fail-on-regression [tolerance]', 'Exit non-zero when a metric drops more than tolerance percentage points (default 0).', false)
  .action(async (dir, { name, folders, level, verbose: isVerbose, onlyFailed, thresholds, baseline, failOnRegression }) => {

    if (isVerbose) {
      console.log({
        dir,
        name,
        folders,
        level,
        verbose: isVerbose,
        thresholds,
        baseline,
        failOnRegression,
        onlyFailed,
      })
    }

    try {
      const files = await searchSubFolders(name, dir, folders, level, isVerbose);
      // Nothing to report: emit no output so the CI step posts no (empty) coverage comment.
      if (files.length === 0) {
        if (isVerbose) console.log('No coverage files found; producing no report.');
        return;
      }

      let baselineTotals = null;
      if (baseline) {
        const baselineFiles = await searchSubFolders(name, baseline, folders, level, isVerbose);
        baselineTotals = new Map();
        await Promise.all(baselineFiles.map(async (filename) => {
          const content = await fs.readFile(filename, 'utf8');
          const key = path.relative(baseline, filename).split(path.sep).join('/');
          baselineTotals.set(key, JSON.parse(content).total);
        }));
        if (isVerbose) console.log(`Loaded ${baselineTotals.size} baseline coverage file(s).`);
      }

      const { report, regressions } = await transformJSON(files, thresholds, {
        baseline: baselineTotals,
        currentRoot: dir,
      });
      process.stdout.write(`# Code Coverage Report

${report}\n`);

      if (failOnRegression !== false) {
        const tolerance = typeof failOnRegression === 'string' ? (parseFloat(failOnRegression) || 0) : 0;
        const breaching = regressions.filter(({ delta }) => Math.abs(delta) > tolerance);
        if (breaching.length > 0) {
          process.exitCode = 1;
          console.error(
            `Coverage regression detected (tolerance ${tolerance}pp):\n` +
            breaching.map(({ package: pkg, metric, delta }) => `  - ${pkg} ${metric}: ${delta}`).join('\n'),
          );
        }
      }
    } catch (error) {
      program.error(error.stderr ? error.stderr.toString() : error.message);
    }
  });


program.parse();

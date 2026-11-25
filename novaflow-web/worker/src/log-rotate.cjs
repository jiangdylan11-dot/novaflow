'use strict';
const fs = require('node:fs');

// Logs only ever append. Past maxBytes the file moves to <name>.1 (one old copy kept) and
// writing starts fresh. A file another process still holds open cannot be renamed on Windows;
// that is skipped and tried again next time.
function rotateLogSync(file, maxBytes) {
  try {
    if (fs.statSync(file).size <= maxBytes) return false;
    fs.rmSync(file + '.1', { force: true });
    fs.renameSync(file, file + '.1');
    return true;
  } catch { return false; }
}

module.exports = { rotateLogSync };

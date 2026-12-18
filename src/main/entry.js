'use strict';

// Process entry: the Quick Resume overlay (X-GAME.exe --quick-resume) must branch off before
// main.js changes userData and takes the single-instance lock of the launcher.
const path = require('path');

if (process.argv.includes('--quick-resume')) {
  require('./quick-resume-main').run({ appRoot: path.resolve(__dirname, '..', '..') });
} else {
  require('./main');
}

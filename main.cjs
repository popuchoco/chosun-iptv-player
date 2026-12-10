const electron = require('electron');
const { startDesktopApp } = require('./src/main/bootstrap.cjs');

startDesktopApp(electron, __dirname);

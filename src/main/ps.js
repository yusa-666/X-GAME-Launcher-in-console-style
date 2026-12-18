'use strict';

const { execFile } = require('child_process');

const PS_PREFIX = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; ";

/**
 * Runs a Windows PowerShell script and returns its captured UTF-8 stdout.
 * The script is passed as an encoded command so quoting/cyrillic never breaks.
 */
function runPowerShell(script, options = {}) {
  const { timeout = 20000, maxBuffer = 16 * 1024 * 1024 } = options;
  return new Promise((resolve) => {
    const encoded = Buffer.from(PS_PREFIX + script, 'utf16le').toString('base64');
    execFile(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout, windowsHide: true, maxBuffer, encoding: 'utf8' },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: error ? (error.killed ? 'timeout' : error.message) : null,
        });
      }
    );
  });
}

function runFile(file, args = [], options = {}) {
  const { timeout = 15000, maxBuffer = 8 * 1024 * 1024, cwd, windowsHide = true, encoding = 'utf8' } = options;
  return new Promise((resolve) => {
    execFile(file, args, { timeout, maxBuffer, cwd, windowsHide, encoding }, (error, stdout, stderr) => {
      resolve({
        ok: !error,
        stdout: stdout == null ? '' : stdout,
        stderr: stderr == null ? '' : stderr,
        error: error ? (error.killed ? 'timeout' : error.message) : null,
        code: error && typeof error.code === 'number' ? error.code : 0,
      });
    });
  });
}

function parseJsonSafe(text, fallback = null) {
  if (!text) return fallback;
  try {
    return JSON.parse(text.trim());
  } catch {
    return fallback;
  }
}

/** A PowerShell single-quoted literal: verbatim text, only ' needs doubling (backslashes stay as-is). */
function psLiteral(value) {
  return "'" + String(value == null ? '' : value).replace(/'/g, "''") + "'";
}

module.exports = { runPowerShell, runFile, parseJsonSafe, psLiteral };

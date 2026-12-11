// Runs after electron-builder signs the app (package.json "afterSign").
//
// Builds are signed ad hoc (no Apple certificate), and an ad-hoc signature
// identifies the app by a hash of its exact files. macOS keeps privacy
// permissions (folder access, automation) per signature, so every rebuild
// looked like a new app and asked for all of them again. Re-signing the app
// bundle with a designated requirement of just its bundle identifier lets
// macOS recognise each new build as the same app and keep what was allowed.
// The helpers inside keep the signatures electron-builder gave them.

const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const { appId } = context.packager.config;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const requirement = `designated => identifier "${appId}"`;
  execFileSync('codesign', ['--force', '--sign', '-', `-r=${requirement}`, app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log(`  • kept a stable identity  requirement=${requirement}`);
};

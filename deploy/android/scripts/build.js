// Build a debug (or release) APK:  npm run build  |  npm run build:launcher  |  npm run build:release
// Needs: JDK 17+, Android SDK (ANDROID_HOME / ANDROID_SDK_ROOT), and `npm install` in deploy/android.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const args = process.argv.slice(2);
const release = args.includes('--release');

function run(cmd, cmdArgs, cwd = HERE) {
  console.log(`\n> ${cmd} ${cmdArgs.join(' ')}`);
  const r = spawnSync(cmd, cmdArgs, { cwd, stdio: 'inherit', shell: win });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

run(process.execPath, [path.join('scripts', 'configure.js'), ...args.filter((a) => a !== '--release')]);
if (!fs.existsSync(path.join(HERE, 'android'))) run('npx', ['cap', 'add', 'android']);
run('npx', ['cap', 'sync', 'android']);

// Windows uses gradlew.bat; macOS/Linux use ./gradlew (made executable just in case).
const gradle = win ? 'gradlew.bat' : './gradlew';
if (!win) fs.chmodSync(path.join(HERE, 'android', 'gradlew'), 0o755);
run(gradle, [release ? 'assembleRelease' : 'assembleDebug'], path.join(HERE, 'android'));

const out = path.join(HERE, 'android', 'app', 'build', 'outputs', 'apk', release ? 'release' : 'debug');
console.log(`\nAPK written to ${out}`);

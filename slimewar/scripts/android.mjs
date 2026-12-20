import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gradleInvocation, verifyGradleWrapper } from './gradle-wrapper.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const android = path.join(root, 'android');
const windows = process.platform === 'win32';
const mode = process.argv[2] || 'doctor';
if (!['doctor', 'build'].includes(mode)) throw new Error('Usage: node scripts/android.mjs [doctor|build]');
const env = { ...process.env };
const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
const javaBin = name => env.JAVA_HOME ? path.join(env.JAVA_HOME, 'bin', name) : name;
for (const name of ['java', 'javac']) {
  const result = spawnSync(javaBin(name), ['-version'], { encoding: 'utf8', timeout: 20000, env });
  const version = `${result.stdout || ''}${result.stderr || ''}`.trim();
  const major = Number(version.match(/(?:version\s+"?|javac\s+)(\d+)/)?.[1]);
  if (result.status !== 0 || !major || major < 17) throw new Error(`${name}: JDK 17 or newer is required. Set JAVA_HOME to a complete JDK.`);
  console.log(`${name}: version ${major}`);
}
const properties = spawnSync(javaBin('java'), ['-XshowSettings:properties', '-version'], { encoding: 'utf8', timeout: 20000, env });
const effectiveJavaHome = `${properties.stdout || ''}${properties.stderr || ''}`.match(/^\s*java.home\s*=\s*(.+)$/m)?.[1].trim();
if (properties.status !== 0 || !effectiveJavaHome || !existsSync(path.join(effectiveJavaHome, 'bin', windows ? 'javac.exe' : 'javac'))) {
  throw new Error('The Java runtime resolves to an incomplete JDK. Select a full JDK through JAVA_HOME.');
}
if (!sdk) throw new Error('Set ANDROID_HOME to an installed Android SDK. See docs/ANDROID.md.');
const tools = windows ? ['aapt2.exe', 'apksigner.bat'] : ['aapt2', 'apksigner'];
for (const name of ['platforms/android-36/android.jar', ...tools.map(tool => 'build-tools/35.0.0/' + tool)]) {
  if (!existsSync(path.join(sdk, name))) throw new Error(`Missing Android SDK component: ${name}`);
}
if (!existsSync(path.join(android, windows ? 'gradlew.bat' : 'gradlew')) || !existsSync(path.join(android, 'gradle/wrapper/gradle-wrapper.jar'))) {
  throw new Error('The committed Gradle wrapper is incomplete.');
}
const verifiedWrapper = verifyGradleWrapper(android);
console.log(`Gradle wrapper verified: ${verifiedWrapper.distributionUrl}`);
env.ANDROID_HOME = sdk;
env.GRADLE_USER_HOME ||= path.join(root, '.android-tools', 'gradle-cache');
env.ANDROID_USER_HOME ||= path.join(root, '.android-tools', 'android-user');
console.log('Android SDK 36, build tools 35.0.0 and Gradle wrapper are present.');
if (mode === 'build') {
  const javaUser = path.resolve(env.GRADLE_USER_HOME, 'java-user');
  mkdirSync(javaUser, { recursive: true });
  // Wrapper bootstrap reads JVM properties before Gradle's project arguments.
  // Keep proxy properties first so the very first distribution download works.
  const args = [`-Duser.home=${javaUser}`];
  if (env.JAVA_HOME) args.push(`-Dorg.gradle.java.home=${env.JAVA_HOME}`);
  // Gradle's Java client does not automatically consume the usual proxy variables.
  for (const protocol of ['http', 'https']) {
    const configured = env[`${protocol.toUpperCase()}_PROXY`] || env[`${protocol}_proxy`];
    if (!configured) continue;
    const proxy = new URL(configured);
    if (proxy.username || proxy.password) throw new Error('Configure authenticated Java proxies outside command-line arguments.');
    args.push(`-D${protocol}.proxyHost=${proxy.hostname}`, `-D${protocol}.proxyPort=${proxy.port || (proxy.protocol === 'https:' ? 443 : 80)}`);
  }
  args.push('-p', android, '--no-daemon', '--console=plain',
    '-Pandroid.builder.sdkDownload=false', 'writeBuildInventory', 'testDebugUnitTest', 'assembleDebug', 'lintDebug');
  const invocation = gradleInvocation(android, effectiveJavaHome, args);
  const result = spawnSync(invocation.command, invocation.args, { cwd: root, env, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

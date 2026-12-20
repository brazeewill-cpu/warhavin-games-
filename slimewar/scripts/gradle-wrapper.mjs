import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Check the reviewed wrapper and distribution pins before running its Java code. */
export function verifyGradleWrapper(androidDirectory) {
  const directory = path.join(androidDirectory, 'gradle', 'wrapper');
  const expected = readFileSync(path.join(directory, 'gradle-wrapper.jar.sha256'), 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('The Gradle wrapper JAR checksum pin is invalid.');
  const actual = createHash('sha256').update(readFileSync(path.join(directory, 'gradle-wrapper.jar'))).digest('hex');
  if (actual !== expected) throw new Error('The Gradle wrapper JAR checksum does not match its reviewed pin.');
  const properties = new Map();
  for (const line of readFileSync(path.join(directory, 'gradle-wrapper.properties'), 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const entry = line.match(/^([A-Za-z][A-Za-z0-9]*)=(.*)$/);
    // Java joins continued lines and processes escapes before resolving keys.
    // Only the official URL's escaped scheme separator is needed here.
    if (!entry || properties.has(entry[1]) || entry[2].replace(/^https?\\:/, '').includes('\\')) {
      throw new Error('The Gradle wrapper properties must use unique canonical keys.');
    }
    properties.set(entry[1], entry[2]);
  }
  const distribution = properties.get('distributionUrl')?.replaceAll('\\:', ':');
  const checksum = properties.get('distributionSha256Sum');
  if (!distribution || !/^https:\/\/services\.gradle\.org\/distributions\/gradle-\d+\.\d+(?:\.\d+)?-bin\.zip$/.test(distribution)
      || !/^[a-f0-9]{64}$/.test(checksum || '')) throw new Error('Use an official HTTPS Gradle distribution with a pinned SHA-256.');
  return { wrapperSha256: actual, distributionUrl: distribution, distributionSha256: checksum };
}

/** Preserve argument boundaries by launching the verified JAR directly on Windows. */
export function gradleInvocation(androidDirectory, javaHome, args, platform = process.platform) {
  if (platform !== 'win32') return { command: path.posix.join(androidDirectory, 'gradlew'), args };
  const jar = path.win32.join(androidDirectory, 'gradle', 'wrapper', 'gradle-wrapper.jar');
  return {
    command: path.win32.join(javaHome, 'bin', 'java.exe'),
    args: ['-Xms64m', '-Xmx64m', '-Dorg.gradle.appname=gradlew', '-jar', jar, ...args],
  };
}

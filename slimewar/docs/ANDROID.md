# Android debug build

The native shell bundles the same static game assets used by the browser. It uses
AndroidX `WebViewAssetLoader` at `https://appassets.androidplatform.net`, has no
Internet permission, and blocks external navigation and subresources. There is
no privileged JavaScript bridge. System Back opens the game menu; backgrounding
pauses and requests a checkpoint. Restoring an active checkpoint begins paused.
OS termination can interrupt pending writes; last-frame recovery is not promised.

## Requirements and commands

- Node.js 24.22.1/npm 11.9.0 and Python 3 for the existing static build/bootstrap.
- A complete JDK 17 or newer (`java` and `javac`), selected through `JAVA_HOME`.
- Android SDK platform 36 and build tools 35.0.0.
- The committed Gradle 8.14.9 wrapper and Android Gradle plugin 8.13.2.
- Android 10/API 29 or newer and an updated Android System WebView 99 or newer
  on the device. An unavailable or older provider shows a native retry screen.

Install SDK components with Android Studio's SDK Manager, or on Linux review the
[Android SDK license](https://developer.android.com/studio#command-tools) and run:

```sh
python3 scripts/setup-android.py --directory "$PWD/.android-tools/sdk" --accept-sdk-license
export ANDROID_HOME="$PWD/.android-tools/sdk"
npm run android:doctor
npm run test:android-tools
npm run android:build
```

The explicit license flag accepts the official SDK agreement for this installation;
setup never runs implicitly as part of a build. No system packages are installed.
The bootstrap downloads the official command-line tools archive, verifies its
pinned SHA-256, rejects archive traversal/symlinks and installs CLI revision 22.0.
It asks the official SDK Manager to install platform 36 and build tools 35.0.0.
Platform 36 revision 2 was observed during development; SDK Manager may deliver a
later compatible revision. The wrapper pins the official Gradle distribution
SHA-256. The doctor/build driver verifies the wrapper JAR against its reviewed
official SHA-256 before executing the wrapper, and requires the official HTTPS distribution
URL and its checksum pin. Updating these pins requires a source review; this is
an integrity check, not an artifact signature or a vulnerability scanner.
No emulator, NDK, paid service, store publication or release signing key is used.

`android:doctor` checks the JDK, SDK files and wrapper without downloading tools.
`android:build` runs JVM unit tests, `assembleDebug` and `lintDebug`. Gradle first
checks the [release record](MODERNIZATION.md) against the proposed web
build before copying the site into generated APK assets. Output:
`android/app/build/outputs/apk/debug/app-debug.apk`. Build caches and generated
assets are ignored; source/assets and Gradle dependency locks remain reviewable.
Runtime third-party notices and complete license text are bundled under
`assets/licenses/`. The inventory records the 13 packaged Maven components and
their inspected POM hashes; build-only dependencies are outside that inventory.
The first build downloads Maven/Gradle dependencies. Keep inherited proxy and CA
settings; the driver maps ordinary proxy hosts/ports to Java properties without
placing credentials on command lines. Authenticated proxies require a separately
configured Java client. TLS certificate verification remains enabled.
The driver keeps Gradle/Android state in `.android-tools` by default and scopes
Java's user directory to its build cache for analytics/debug-key state. It never
rewrites the process's `HOME` environment variable. A custom `GRADLE_USER_HOME`
or `ANDROID_USER_HOME` is preserved. Java must resolve to a complete JDK, including
`java.home/bin/javac`, rather than a launcher overlay on a runtime-only install.

The Windows driver invokes the verified JAR through `java.exe` with separate
arguments. Use Gradle properties or standard JVM configuration for local
settings. The Windows driver skips the batch script's parsing of `JAVA_OPTS`
and `GRADLE_OPTS`. Native Windows and macOS acceptance remains open.

### SDK XML warning on Linux

With command-line tools 22.0 and Android Gradle plugin 8.13.2, Gradle may
report that it understands SDK XML up to version 3 and encountered version 4.
The installed `platforms/android-36/package.xml` uses `repository2/04`
for its platform details. The plugin's `sdklib` 31.13.2 ships repository
schemas through `sdk-repository-03.xsd`. This concerns SDK package metadata.
The app manifest and save files use separate formats.

On this configuration, `npm run android:doctor` found the SDK and
`npm run android:build` completed assembly, JVM tests and lint. If the build
fails, check the failing task and installed SDK versions first. Leave
SDK-managed files intact. Recheck the warning on the next plugin upgrade.

### Checking published Android dependency advisories

`npm run android:build` writes the resolved buildscript classpath to
`android/build/reports/build-classpath.txt`. Run the build before each
comparison so the inventory matches the current checkout. Download a fresh
[OSV Maven snapshot](https://osv-vulnerabilities.storage.googleapis.com/Maven/all.zip)
outside the checkout. With that file saved as `/tmp/Maven.zip`, run

```sh
python3 scripts/audit-android.py /tmp/Maven.zip android/build/reports/build-classpath.txt android/app/gradle.lockfile --check
```

The comparison runs locally without uploading project coordinates. Review
the snapshot's SHA-256, modification dates, record count and scope counts
in the JSON report. Exit status zero requires no active matches. Investigate
any failure, including unsupported version formats and incomplete inputs.
The checker covers the observed Maven version forms and single closed-open
OSV intervals. It excludes withdrawn records. It cannot establish whether
code is reachable, prove feed completeness or assess the SDK, Gradle's own
internal libraries, JDK, device OS or the installed WebView.

The Android plugin's buildscript constraints cover Commons Compress, Guava,
JDOM, jose4j, Bouncy Castle and Netty. Keep related modules aligned when
reviewing their advisories. The Gradle verification file retains checksums
needed by other configurations. Use the resolved inventory to determine
which versions run in the build. Check new artifact hashes against their
official repositories before accepting verification metadata.

### Debug package and local saves

The debug identifier is `com.herogames.slimewar.debug`. It is provisional and
must be reviewed before a release. Debug APKs are signed with the standard local
debug key, are not a Play Store release, and should only be installed for testing.
Browser/site saves and native saves have separate origins and are not transferred
automatically. Clearing Android app data or uninstalling removes local saves.

## Validation boundaries

Compilation, lint and JVM URL-policy tests do not establish device behavior.
Record actual build results in `REBUILD_LOG.md`. Test on a device/emulator before
claiming Android playability: launch offline, rotate, background/foreground,
restore after process death, save/load all slots, update APK without data loss,
font scaling, cutouts/system bars/keyboard, TalkBack and Switch Access. Sustained
frame rate, battery, thermal and memory measurements remain separate gates.
There is no blanket Android, Google Play, ADA or WCAG conformance claim.

Executed on 2026-11-07: SDK bootstrap installed its requested packages in a fresh
directory; JDK 21.0.12.1, Gradle 8.13 and AGP 8.13.2 built the debug APK. All three
JVM policy tests pass; lint reports zero errors and three reviewed warnings
(the newer Back attribute, a newer available Gradle, and required JavaScript).
The legacy Back-method suppression is limited to the API 29–32 fallback;
API 33+ uses its registered modern callback. APK signature v2, all 13 web assets,
four license assets, minimum/target APIs and absence of permissions were checked.
No emulator/phone tests were run. ADB host startup failed because it attempted
to create `/home/agent/.android` on the read-only filesystem, even with SDK user
directory variables set. This does not establish whether a device is connected.

Executed on 2026-11-08 for 0.3.0-debug (versionCode 3): native build, all three JVM
tests and lint pass again, with zero lint errors and the same three warnings.
APK v2 signature verifies against the same debug certificate as 0.2.0. All 22
web assets and four license files match the build/source; minimum API 29,
target API 36 and zero permissions are unchanged. The APK is 3,351,222 bytes,
SHA-256 `949377b74a1dee37dfd64f0b0fc33b58bb11a25128bb7e4c2df53adee40bc17d`.
The controller's rapid-input and recovery changes have browser coverage in
[ROBUSTNESS.md](ROBUSTNESS.md). Device acceptance remains NOT RUN.

Executed on 2026-11-08 for 0.4.0-debug (versionCode 4): assembly, three JVM tests
and lint pass, with zero lint errors and the same three warnings. Signature v2
verifies with the same debug certificate as 0.3.0. All 22 web assets (196,156
bytes before integrity.json) match current source/build, and four license files
match source. API 29/36 and zero permissions are unchanged. APK: 3,333,032 bytes,
SHA-256 `e9c54284f178774093ce736e98f39514581df13fc1e616eccaf1fa7afc4320da`.
Campaign retry/reload acceptance is documented in [CAMPAIGN.md](CAMPAIGN.md).
Device testing remains NOT RUN.

Executed on 2026-11-08 for 0.5.0-debug (versionCode 5): assembly, three JVM tests
and lint pass, with zero errors and three existing reviewed warnings. All 23 web
assets (237,353 bytes before integrity.json), including campaign.js, match current
source/build. Four license files match source; test fixtures, keys and Git data
are excluded. V2 signature uses the same debug certificate as 0.4.0. API29/36 and
zero permissions are unchanged. APK: 3,372,916 bytes, SHA-256
`242c9b458d1357624161e3ae62fce596b86adf8209ca7950d5a037fa158b7578`.
Regional/tactical browser acceptance is documented in [EXPANSION.md](EXPANSION.md).
Installed APK update and physical-device acceptance remain NOT RUN.

Executed on 2026-11-09 for 0.6.0-debug (versionCode 6): assembly, three JVM tests
and lint pass (zero errors, three existing warnings). All 24 web assets/integrity,
including expeditions.js, match current source/build; four licenses match source.
No keys, Git data, test fixtures or permissions are included. V2 signature retains
the 0.5.0 debug certificate; API29/36 are unchanged. APK: 3,391,161 bytes, SHA-256
`5b45ffe94fd2b14ec3e48ef09203c1ed12b36eb65f97c840641e04c3ed11e799`.
The complete web payload is 276,132 bytes before integrity.json. See
[EXPEDITIONS.md](EXPEDITIONS.md) for new-mode acceptance. Physical-device and
installed-update testing remain NOT RUN.

Official references consulted:

- [AGP 8.13 compatibility](https://developer.android.com/build/releases/agp-8-13-0-release-notes)
  (Gradle 8.13, JDK 17 minimum, maximum API 36.1).
- [Local WebView content](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content).
- [AndroidX WebKit releases](https://developer.android.com/jetpack/androidx/releases/webkit).
- [SDK command-line tools and checksums](https://developer.android.com/studio#command-tools).
- [Gradle wrapper integrity](https://docs.gradle.org/8.14.9/userguide/gradle_wrapper.html#sec:verification).

0.6.1-debug (versionCode 7), 2026-11-09: assembly, all three JVM tests and lint
pass (0 errors, the same 3 reviewed warnings). APK is 3,365,101 bytes; its V2
certificate matches 0.6.0. All 24 bundled web files (290,045 bytes before integrity)
and four licenses match current source/build, with no permissions or new native
bridge. Record inspection/repair/archive copying uses ordinary WebView APIs;
physical install/update, clipboard fallback, archive/slot retention and process
death remain NOT RUN. The separate recovery guide documents the version-2 best
record envelope and the downgrade limitation while an archive exists.

0.7.0-debug (versionCode 8), 2026-11-09: assembly, three JVM tests and lint pass
(0 errors/3 existing reviewed warnings). APK3,370,490 bytes; V2 certificate
matches0.6.1. All25 bundled web files (303,826 bytes before integrity) and4licenses
match current source/build. No permission/dependency/native bridge was added.
The new roster and clock guards have browser/Node acceptance; installed-device
roster, retained slots/archive, clipboard/lifecycle/rotation and accessibility
acceptance remain NOT RUN.


0.8.0-debug (versionCode9), 2026-11-15: assembly,3JVM tests and lint PASS
(0errors/3existingreviewedwarnings). APK 3,408,647bytes, V2signature/
certificate matches0.7.0. All25web files (314,115bytes beforeintegrity)
and4licenses match current source/build. No permission/dependency/bridge added.
Planning and keyboard intent have browser acceptance; installed-device update,
slots/archive retention, physical input, lifecycle and assistive tests NOT RUN.


0.9.0-debug (versionCode10), 2026-11-15: assembly, three JVM policy tests and lint
PASS (zero errors, three existing reviewed warnings). APK 3,380,099 bytes;
V2 certificate matches 0.8.0. All 26 web files (332,273 bytes before
integrity) and four licenses match current source/build. Portable text-code UI
needs no new permission/native bridge. Cross-context and offline browser transfer
pass; installed-device clipboard limits, update retention, lifecycle and assistive
acceptance remain NOT RUN. Local ten-slot saves retain their existing behavior.


0.9.1-debug (versionCode11), 2026-11-15: assembly, three JVM policy tests and lint
PASS (zero errors, three existing reviewed warnings). APK 3,382,465 bytes;
V2 certificate matches 0.9.0. All 27 web files (337,754 bytes before integrity)
and four licenses match current source/build. No permission, native bridge or
runtime dependency was added. The default sandbox blocked Gradle's local IP
lookup; the same build passed with sandboxed network access. This is an executor
permission requirement, not a game fallback. Demand-based paint and generation
safety have browser/Node evidence. Install over 0.9.0 and verify slots/archive/
preferences, lifecycle/process death, rotation, physical input and assistive
technology; those device checks remain NOT RUN.


0.10.0-debug (versionCode12), 2026-11-15: assembly, three JVM policy tests and
lint PASS (zero errors, three existing reviewed warnings). APK 3,388,726 bytes;
SHA256 `22d12b39c18572bb362f44ac37c6af903ac3aaf6316916ec2c72d81e015e436f`. V2 certificate matches 0.9.1. All 28 web files
(353,654 bytes before integrity) and four licenses match current source/build.
API29 minimum/API36 target, zero permissions and no new bridge/dependency persist.
The SDK XML-version warning is nonblocking in this existing toolchain; the final
build completed. Guided practice and routing have browser/Node acceptance.
Install over 0.9.1 to check retained slots/archive/preferences, physical tutorial
controls, input, clipboard, rotation, process death and assistive technology.
Those installed-device checks remain NOT RUN.


0.11.0-debug (versionCode13), 2026-11-15: assembly, three JVM policy tests and
lint PASS (zero errors, three existing reviewed warnings). APK 3,392,937 bytes;
SHA256 `8819813a44944cc9b7a4ddf3fdba9efd2dca65a9988f075b8b0cd968600c7400`. V2 certificate matches 0.10.0. All 29 web files
(365,151 bytes before integrity) and four licenses match current source/build/APK.
API29 minimum/API36 target and zero permissions persist; no bridge/dependency added.
Inspection/cursor fixes have browser and Node acceptance. Install over 0.10.0 and
verify retained slots/archive/preferences, paused physical touch inspection,
node navigation, keyboard/clipboard, rotation/process death and assistive technology.
Those installed-device checks remain NOT RUN.


0.12.0-debug (versionCode14), 2026-11-16: assembly, three JVM policy tests and
lint PASS (zero errors, three existing reviewed warnings). APK 3,396,676 bytes;
SHA256 `0751d42b254f4e75adadd746a91ca24bebc3b133ae4e65784d6b32e5296012f9`. V2 certificate matches 0.11.0. All 30 web files
(374,593 bytes before integrity) and four licenses match current source/build/APK.
API29 minimum/API36 target and zero permissions persist; no bridge/dependency added.
Home supply, quotes and campaign/refund fixes have browser/Node acceptance. Install
over 0.11.0 to check retained slots/archive/preferences, supply/upgrade controls,
physical input/clipboard, rotation/process death and assistive technology.
Those installed-device checks remain NOT RUN.

0.13.0-debug (versionCode15), 2026-11-16: assembly, three JVM policy tests and
lint PASS (zero errors, three existing reviewed warnings). APK 3,401,044 bytes;
SHA256 `060df69623095b9f3424ed130393df56f0079008b5358292e06642ed011f7931`.
V2 certificate matches 0.12.0. All 31 web files (386,565 bytes before integrity),
the integrity manifest and four licenses match source/build/APK. API29 minimum,
API36 target and zero permissions persist. Battle debrief, continuation and retry
changes add no native bridge or runtime dependency. Install over 0.12.0 to check
retained slots/archive/preferences, terminal result navigation and seed retention,
physical input/clipboard, rotation/process death and assistive technology.
Those installed-device checks remain NOT RUN.

0.14.0-debug (versionCode16), 2026-11-17: assembly, three JVM policy tests and
lint PASS (zero errors, three existing reviewed warnings). APK 3,408,774 bytes;
SHA256 `b39bff5b47363fb8ce603d2abf659f42c1901a1b17223d370aa78057d6952d11`.
V2 certificate matches 0.13.0. All 31 web files (391,493 bytes before integrity),
the integrity manifest and four licenses match source/build/APK. API29 minimum,
API36 target and zero permissions persist. Manual-slot safety/recovery adds no
native bridge or runtime dependency. Install over 0.13.0 to verify retained slots,
archives/preferences, unavailable-slot refresh, damaged-metadata recovery,
conditional Save, physical input/clipboard, rotation/process death and assistive
technology. These installed-device checks remain NOT RUN.

0.15.0-debug (version code 17), 2026-11-17. Android assembly, three JVM policy
tests and lint passed with zero errors and three existing warnings. The APK is
3,404,416 bytes with SHA-256
`13935206c6c6fb0931b5ec42aa1898e7518d84840f792d1cd6fcd0c0aaaa4936`.
All 31 runtime assets and four licenses match the source and build, and the v2
signing certificate matches 0.14.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Installed update retention, lifecycle and
assistive technology checks remain pending.

0.16.0-debug (version code 18), 2026-11-17. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,552 bytes. SHA-256
`17ba752fd0585dc1bfd296bf4a74a01f998e54213caf5a9bbac978459904eb3a`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.15.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.17.0-debug (version code 19), 2026-11-17. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,760 bytes. SHA-256
`62d513ddecc8733c193eed39fdab851be2ebf1c8acafbf4bcb3552902a019a2a`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.16.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.18.0-debug (version code 20), 2026-11-17. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,772 bytes. SHA-256
`4897409939cdc29b275eb7e0e3b92f5b818860d8fd264e02d3512f31ad8b9b3e`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.17.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.19.0-debug (version code 21), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,792 bytes. SHA-256
`ef3bf99f8ebb302cd5911c273878d76049a31e152d24613888eb3a1025fead10`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.18.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.20.0-debug (version code 22), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,856 bytes. SHA-256
`c38eab2351177498cfc4f9f4330731924a8edec0d118cfb56c0b1ea774516c7d`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.19.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.21.0-debug (version code 23), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,860 bytes. SHA-256
`2a2cbf16cff4432cf576bcd784c4669018208dc03a339f1384990febd25b65b1`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.20.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.22.0-debug (version code 24), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,404,940 bytes. SHA-256
`58bb127e0f26b32f5f9a387169a2f4a50ab04405655d6be78dccf863b7313c5f`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.21.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.23.0-debug (version code 25), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,104 bytes. SHA-256
`c71a648200e70125d042a9d1bed3bc0737a7c1870131ef07e81185b031430684`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.22.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.24.0-debug (version code 26), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,268 bytes. SHA-256
`a2007285f7607025ed5db46b27c248e3e6db392e68f57e0391f25cce9878bcf1`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.23.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.25.0-debug (version code 27), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,408 bytes. SHA-256
`a6d805d4c01be583f47b5c71817ed88be73f39a923aaf9d88ac1f6f72fa8ae77`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.24.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.26.0-debug (version code 28), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,568 bytes. SHA-256
`a8014957b5527f4b3f7bafa27403768e45bd7a8d6b9837954de0632cd8af9c6c`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.25.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.27.0-debug (version code 29), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,684 bytes. SHA-256
`3e2f25c5979d532190e6bece8ef2259f1408fa6ebe9e884265710d8e4dcaf74d`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.26.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.28.0-debug (version code 30), 2026-11-18. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,848 bytes. SHA-256
`35519c84a9715cff83d151cc9a1e9661be7816cbb998d92fb5931fd78dfe1afa`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.27.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.29.0-debug (version code 31), 2026-11-19. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,405,956 bytes. SHA-256
`50279e61561b58f76f7be4e23d1befddd7c735ce932815df4f7f97958be7ab9c`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.28.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.30.0-debug (version code 32), 2026-11-19. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,406,020 bytes. SHA-256
`562bfe80d5f171986adde7b71335d691460f93c74e0553e98098bcb6c25f55d2`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.29.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.31.0-debug (version code 33), 2026-11-19. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,406,084 bytes. SHA-256
`5616f00cd0cf3932eb16ff5dff739b0883c2ca13acf18a26dfe6e3696f94484a`.
All 31 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.30.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device update retention and lifecycle testing
remain pending.

0.32.0-debug (version code 34), 2026-11-19. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,407,236 bytes. SHA-256
`f2ae13e4a3dd92f4753f191e66bc526fbe14e3dcbc9edbaefda6f949b68604d7`.
All 32 runtime assets, including the preview worker, and four licenses match
source and build. The v2 signing certificate matches 0.31.0. The package targets
API 36, requires API 29 or later and declares zero permissions. Regenerating the
APK after moving aside the incremental output removed 46,824 bytes of archive
gaps. Offline worker loading passed in Chromium. Native WebView worker loading,
device update retention and lifecycle testing remain pending.

0.33.0-debug (version code 35), 2026-11-25. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,408,239 bytes. SHA-256
`8194e69663f0fb7b065c8c06c04c3dd948180f4684c58a3c6ab9a67e78379a7e`.
The 33 runtime assets include both portable checkpoint workers. Packaged
assets and four licenses match source and build. The v2 signing certificate
matches 0.32.0. The package targets API 36, requires API 29 or later and declares
zero permissions. Native WebView worker loading, updates and saved-game
retention remain pending on a device.

0.34.0-debug (version code 36), 2026-11-25. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,408,487 bytes. SHA-256
`9ebcd1a4c445dd5961a2e044a8775a3b4c4b0cf5301f6efcc5e65fadaa937d8d`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.33.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device layout, update retention and sustained
performance remain pending.

0.35.0-debug (version code 37), 2026-11-25. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,409,215 bytes. SHA-256
`4980bcc993f8981d649013ba282bb0b796d9298a54353082b0fbf01d92246591`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.34.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Device lifecycle and saved-game retention
remain pending.

0.36.0-debug (version code 38), 2026-11-25. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,409,911 bytes. SHA-256
`ca3daf723866e09b22c54cd8481d3c59be5d8bfe8c9c229efdcf70f694ccac85`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.35.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Native device lifecycle, installed update
retention and assistive-technology testing remain pending.

0.37.0-debug (version code 39), 2026-11-25. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,410,355 bytes. SHA-256
`4c658b2fdd4b5709a9d37c3a2c7ab45a0da2d6423a6190ceb2510583709a45c9`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.36.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Native device lifecycle, installed update
retention and assistive-technology testing remain pending.

0.38.0-debug (version code 40), 2026-11-26. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK is
3,411,247 bytes. SHA-256
`08418beeb3fe197a7b135915b1d5ce9714f1f01151a2f8f061c3701559e78d4f`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.37.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Regenerating the APK after moving aside the
incremental archive removed 49,631 bytes. Device behavior for the new controls,
lifecycle, installed updates and assistive technology remains pending.

0.39.0-debug (version code 41), 2026-11-26. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK
is 3,411,879 bytes. SHA-256
`7fd161adcdc809a6e5fede38d76801ed350bee8537b603d4ae83eb78d9e4a7d6`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.38.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Physical Android layout, lifecycle,
installed-update retention and assistive technology remain pending.

0.40.0-debug (version code 42), 2026-11-26. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK
is 3,412,211 bytes. SHA-256
`7b5bef621053ae88480202aba069d859d97100d102674619c9d023a745601f6a`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.39.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Physical Android layout, mixed touch and
keyboard input, lifecycle and update retention remain pending.

0.41.0-debug (version code 43), 2026-11-26. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK
is 3,413,051 bytes. SHA-256
`6d4a8de3a7f7f63a67360bf6b4d203ae575c4cb76eecab16bfdd80cb87a6b685`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.40.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android input, layout, lifecycle and
update retention remain pending.

0.42.0-debug (version code 44), 2026-11-26. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK
is 3,413,243 bytes. SHA-256
`855ac3685c9c2c9fa7f435db0e1031f144a3e1c0997337ae551bd63dbee44d01`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.41.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android timing, lifecycle and update
retention remain pending.

0.44.0-debug (version code 46), 2026-11-27. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK
is 3,413,563 bytes. SHA-256
`53c96aa7862f004dc8cb42cabd02956a31fde7d9aa297573c61cf4c59c48230b`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.43.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android purchase, restore and update
retention remain pending.

0.43.0-debug (version code 45), 2026-11-27. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The APK
is 3,413,335 bytes. SHA-256
`2f148836ecd2af8033c3e07726003d449dd7e845013ebe5e6d408860949192de`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.42.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android capture, restore and update
retention remain pending.

0.45.0-debug (version code 47), 2026-11-27. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. A fresh
offline packaging pass removed 51,869 bytes of incremental ZIP overhead.
The signed APK is 3,414,255 bytes. SHA-256
`1d7dbf4dea506c0d1aa0ed50c44de4f771fe1669fd52c61972851e7a76159370`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.44.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android purchase, restore and update
retention remain pending.

0.46.0-debug (version code 48), 2026-11-27. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,415,091 bytes. SHA-256
`f3c6118537cf4b3fe6c5207e2b3616bc27f91cbacdc635e5c47ff52dec11dc46`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.45.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android upgrade, restore and update
retention remain pending.

0.47.0-debug (version code 49), 2026-11-28. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,416,731 bytes. SHA-256
`7c8968512a557a69cf13e38a83ed8cccbdd1b332684aabcdd0c17e3d14669390`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.46.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android construction guidance, restore
and update retention remain pending.

0.48.0-debug (version code 50), 2026-11-28. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,418,039 bytes. SHA-256
`273fc3eeb692ba1f6b658aee2a2289cff3c869327b39b09db49e0693ba6e47f0`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.47.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android Barracks guidance, restore and
update retention remain pending.

0.49.0-debug (version code 51), 2026-11-28. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,418,571 bytes. SHA-256
`c71f407b408cc67d68caf2516f92cfa96ade76c002eb1f43e93dc11c958b77dd`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.48.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android targeting guidance, restore and
update retention remain pending.

0.50.0-debug (version code 52), 2026-11-28. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,419,287 bytes. SHA-256
`98a89976a5f0a157b8ac5932062b6873a9cf8d097991197a946136a5a91cb92b`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.49.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android targeting previews, restore and
update retention remain pending.

0.51.0-debug (version code 53), 2026-11-29. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,420,123 bytes. SHA-256
`384deb17b5ad048017a7c9a4c30885836fb9bee48e76e3bbdb21052aa7980ad9`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.50.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android target-marker focus, restore
and update retention remain pending.

0.52.0-debug (version code 54), 2026-11-29. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,421,067 bytes. SHA-256
`671c1364a78801b10344d0ab3cb965c4356ac285158ba2c1dfea27863a63dc50`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.51.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android pulse practice, restore and
update retention remain pending.

0.53.0-debug (version code 55), 2026-11-29. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,422,767 bytes. SHA-256
`8d2d4e015b50fb268f533971644d793be2a87b4235f553c414401866e653dc4b`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.52.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android pulse aiming, restore and
update retention remain pending.

0.54.0-debug (version code 56), 2026-11-30. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,425,335 bytes. SHA-256
`1304e761f279000fc8154b64fa3c6a893df90c1610f4404f4107a28a72584694`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.53.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android rally preview, restore and
update retention remain pending.

0.55.0-debug (version code 57), 2026-11-30. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,426,199 bytes. SHA-256
`36c915c225c656f6c4619f09cca9e8350b39b10ce74c5bb203b38bd3d192c1e0`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.54.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android rally map picking, restore
and update retention remain pending.

0.56.0-debug (version code 58), 2026-11-30. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,427,611 bytes. SHA-256
`8e97ec189d261381c20b6431424769cbd99b5215643fc3812eaca20c5a91aaa2`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.55.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android ward aiming, restore and
update retention remain pending.

0.57.0-debug (version code 59), 2026-11-30. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,428,579 bytes. SHA-256
`5310c811afa951bbf1586531ad905b345787cec1ed421522d1f2cfd59a3232be`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.56.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android ward confirmation, restore
and update retention remain pending.

0.58.0-debug (version code 60), 2026-11-30. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,428,651 bytes. SHA-256
`63ad510f8ec78953acbaf67d528b0b1af3ba05effae979a80e441cb2246b8bd3`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.57.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android tower confirmation, restore
and update retention remain pending.

0.59.0-debug (version code 61), 2026-12-01. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,429,055 bytes. SHA-256
`1995630753a5ca38f69a17ccf41a8f854082e122d956fc35f993eb4db871010a`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.58.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android live previews, restore and
update retention remain pending.

0.60.0-debug (version code 62), 2026-12-01. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,429,167 bytes. SHA-256
`7824385c48bdcf01cbbc435847536e0be2c0689520df6d46182b823fcbc5e2eb`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.59.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android staged ward previews,
restore and update retention remain pending.

0.61.0-debug (version code 63), 2026-12-01. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,429,995 bytes. SHA-256
`0be3e4804215b7c8de845e9e2cfabcd932cfb897190157782a17fe09a043b713`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.60.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android nearby placement, restore and
update retention remain pending.

0.62.0-debug (version code 64), 2026-12-02. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,430,535 bytes. SHA-256
`3376bc7ee32af2745bab14ea0ca8eb0d152c3a27fd5d2332c8f01c023d7ca451`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.61.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android nearby-site markers, restore
and update retention remain pending.

0.63.0-debug (version code 65), 2026-12-02. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,430,971 bytes. SHA-256
`1f36144eeca00c67786656eab253a90b730c9581c448254daaf7e89eb2cf6689`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.62.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android nearby focus, restore and
update retention remain pending.

0.64.0-debug (version code 66), 2026-12-02. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,431,071 bytes. SHA-256
`cb1342d8b19b0136e43db66c94835331e00ee435614538b04984dede46a6d654`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.63.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android live nearby suggestions,
restore and update retention remain pending.

0.65.0-debug (version code 67), 2026-12-03. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,431,259 bytes. SHA-256
`fb1fe42f5923befb58ef1e7dd9d08138b1625c174c0644e6e37569ab8a17a2bf`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.64.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android placement status, restore and
update retention remain pending.

0.66.0-debug (version code 68), 2026-12-03. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,431,523 bytes. SHA-256
`e9a592a1170e5b00209d85dbfea4d2a4fbfbf511b2f6c2f0fa6d11c999d0705d`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.65.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android staged focus, restore and
update retention remain pending.

0.67.0-debug (version code 69), 2026-12-03. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,431,671 bytes. SHA-256
`a2448cceac4ad35f60a1e6a6ad90891a4b32774913d3d10aeeea821c0fe841ee`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.66.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android upkeep previews, restore and
update retention remain pending.

0.68.0-debug (version code 70), 2026-12-03. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,432,055 bytes. SHA-256
`60dafce1a66b1b1ff60e46dd8dbb418712c5ced21734728bdc64090282093f5b`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.67.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android supply forecasts, restore and
update retention remain pending.

0.69.0-debug (version code 71), 2026-12-04. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,432,951 bytes. SHA-256
`5c5f9f2f88f3942c9b916ffa43dfcc76904f61104011a859cdd4c1a3e94d8ba6`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.68.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android supply review, restore and
update retention remain pending.

The incremental APK contained 61,531 bytes of reclaimable packaging overhead.
With the audited static build and the documented toolchain environment, running
the command below from `android/` regenerated the package. All 85 archive
entries matched byte for byte, and signing and asset verification passed again.

```sh
./gradlew --offline --no-daemon -Pandroid.builder.sdkDownload=false \
  :app:packageDebug --rerun :app:assembleDebug -x :app:buildGame
```

0.70.0-debug (version code 72), 2026-12-04. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,433,283 bytes. SHA-256
`c9fbc238da2292988369dc8f79b48d47aa8b7d26b088417a13ca77b857e577bc`.
All 33 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.69.0. The package targets API 36, requires API 29 or later
and declares zero permissions. Physical Android command-panel input, restore
and update retention remain pending.

0.71.0-debug (version code 73), 2026-12-04. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,433,861 bytes. SHA-256
`527cc77118f0cecbc1c1801dd1a6d4baea1d83fb4b89f5061a556eec9da2b67c`.
All 34 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.70.0. The package targets API 36, requires API 29 or later
and declares zero permissions. The Python launcher and its guide ship in the
browser ZIP. The packaged app opened in a Chromium simulation of Android's
asset URL and Content Security Policy. Physical Android startup, restore and
update retention remain pending.

0.72.0-debug (version code 74), 2026-12-04. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,434,333 bytes. SHA-256
`70f55c561da65534f1ccf237f803d020f3d0f5009c36e1e5819b64d08f158c3c`.
All 34 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.71.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Repacking with the command documented
for 0.69.0 reclaimed 62,020 bytes and preserved all 86 ZIP entries.

Chromium applied Android's asset origin, path rules and Content Security
Policy to the finished build. Healthy startup opened IndexedDB. With a
required asset unavailable, Retry stayed on the Android asset origin and
reopened the paused battle when the asset returned. A late fault after the
menu opened left Retry focused and usable after native Back. Physical Android
launch, offline restore and update retention remain pending.

0.73.0-debug (version code 75), 2026-12-04. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,434,441 bytes. SHA-256
`0fe0003ab88b7e56201998e01f174da3fec08993527f56c851246b8744718e37`.
All 34 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.72.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Android serves the bundled game directly
at its asset origin.

The signed 0.72.0 and 0.73.0 APK assets were exercised in separate Chromium
processes using the same profile and the native Content Security Policy. The
second process reopened the same paused level 1 battle and matched both the
automatic checkpoint and manual slot digests. APK application ID, launcher
activity and v2 certificate matched, and the version code advanced from 74 to
75. Physical Android install, offline launch and upgrade remain pending.

0.74.0-debug (version code 76), 2026-12-10. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,435,481 bytes. SHA-256
`69bd5479b6ad90a45fc23332357acae50b81010f52f6ecf650b51def330b9890`.
All 34 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.73.0. The package targets API 36, requires API 29 or
later and declares zero permissions.

Back now closes the activity from the native startup error screen. Both Back
handlers still open the game menu when the WebView is running. Android SDK
compilation and bytecode checks covered the shared route. Physical Back
gestures on devices remain pending.

Chromium loaded the signed 0.73.0 and 0.74.0 APK assets in separate processes
with a shared profile under the native asset origin and Content Security
Policy. The paused level 1 battle, automatic checkpoint and manual slot
survived the change of APK assets. Physical Android install, offline launch
and update retention remain pending.

0.75.0-debug (version code 77), 2026-12-10. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,436,053 bytes. SHA-256
`84e6ab3534368907c65fa108694fdacc355b30c4ca7c0b5609e97523ca83f385`.
All 34 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.74.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Chromium matched the paused battle,
automatic checkpoint and manual slot across the two signed APK asset sets.
Physical-device acceptance remains open.

0.76.0-debug (version code 78), 2026-12-11. Android assembly and all three JVM
checks passed. Lint reported zero errors and three existing warnings. The
signed APK is 3,436,901 bytes. SHA-256
`d8cc40f575051c0355b3a38bfff308f28f050ba6afd8bda7643183855e9750a3`.
All 34 runtime assets and four licenses match source and build. The v2 signing
certificate matches 0.75.0. The package targets API 36, requires API 29 or
later and declares zero permissions. Chromium matched the paused battle,
automatic checkpoint and manual slot across both signed APK asset sets using
the native asset origin and Content Security Policy. Physical-device acceptance
remains open.

0.81.0-debug (version code 83), 2026-12-12. The 3,441,921-byte APK has SHA-256
`9bc7eed5d09ee4a50b26945428ca463e8713dc912cdd09ab1ee804ebccd95d4b`.
A clean offline build and a rerun of the packaging task produced the same
APK. The initial incremental package contained the same 86 entries with
2,478 extra bytes. All 34 game assets, the integrity manifest and four
licenses match. The v2 certificate matches code 82. Minimum API 29, target
API 36 and zero permissions are unchanged. The three JVM tests passed.
Lint reported zero errors and two existing warnings for WebView JavaScript
and the API 33 Back attribute. The SDK XML and Gradle warnings remain open.
Two Chromium processes using the packaged assets and native origin retained
the paused automatic and manual saves across versions. Android installation,
upgrade and process-death testing remain open.

0.82.0-debug (version code 84), 2026-12-13. The APK is 3,443,929 bytes,
up 2,008. Its SHA-256 is
`7bf1fb97e0d5c48cfc7cb95429b560ee993950a735bed440d5569f90d883358e`.
All 34 web files, the integrity inventory and four licenses matched the
build and source. The v2 signing certificate matches code 83. Minimum API
29, target API 36 and zero declared permissions remain unchanged. All three
JVM checks and ten Android tooling tests passed. Lint found zero errors
and the same two warnings about JavaScript and the API 33 Back attribute.
SDK XML and Gradle deprecation warnings remain open. Two Chromium processes
used the signed APK assets, native origin and content policy to verify the
paused automatic and manual saves across versions. Code 83 to 84 installation,
offline restart after process death and assistive input still need a device.

0.83.0-debug (version code 85), 2026-12-13. The APK is 3,445,977 bytes,
up 2,048. Its SHA-256 is
`7d58b7a036572a9ba7ac84607893df6358155c863e157e4c46d3afd272144860`.
All 34 web assets, the integrity inventory and four licenses matched.
The v2 signing certificate matches code 84. Minimum API 29, target API 36
and zero declared permissions are unchanged. All ten Android tooling and
three JVM tests passed. Lint found zero errors and the same two warnings
for WebView JavaScript and the API 33 Back attribute. SDK XML and Gradle
deprecation warnings remain open. Chromium using the two APKs' assets
and Android origin retained the paused automatic and manual saves.
Installation, upgrade from code 84 and offline restart after process
death still need an authorized device.

0.84.0-debug (version code 86), 2026-12-13. The APK is 3,446,993 bytes,
up 1,016. Its SHA-256 is
`c5616f3c68dcaabaee144eb9c81711034f736880fd0b8e3056284364fdbb5bd8`.
The v2 signing certificate matches code 85. All 34 web assets, integrity
inventory and four licenses matched. Minimum API 29, target API 36 and
zero declared permissions remain unchanged. The three JVM tests and ten
tooling tests passed. Lint found zero errors and the two existing warnings
about WebView JavaScript and the API 33 Back attribute. SDK XML and Gradle
deprecation warnings remain open. Using both APKs’ signed assets in separate
Chromium processes preserved the paused automatic and manual saves and
the accessibility settings. At 390 × 844 both the live label and board
fit after returning to Map. A physical upgrade, WebView behavior and
offline restart after process death still need device testing.

## 0.85.0 · Flood source status

The Linux debug build produced version code 87, 3,448,005 bytes. Its
34 runtime files and integrity manifest matched the browser build.
The APK passed signature verification with the same debug certificate as
code 86, requested zero permissions and retained the four license files.
Three JVM tests and ten Android tooling tests passed. Lint reported zero
errors and the existing JavaScript and API 33 back callback warnings.
The Android SDK XML and Gradle deprecation warnings remain open.

The December 18, 2026 Maven snapshot contained 7,356 records. The local
checker matched no active advisory to the 130 build, 14 runtime or two
additional unit test coordinates. The release report records the feed and
input hashes. This comparison excludes the host, SDK and system WebView.

Chromium loaded the signed assets on the native origin in two processes.
After the simulated 86 to 87 change, the manual and automatic checkpoints,
navigation and active source text matched. Actual installation, upgrades,
offline process death, battery use and accessibility need a physical device.

## 0.86.0 · Live Flood coverage

Debug code 88 is 3,448,457 bytes, with SHA-256
`359a6dac8426fbb670dee2d7fe901f8e8bbbbe25fc9db9ba73f3665864603c44`.
The V2 signature uses the same certificate as code 87. The APK requests
no permissions and retained all four license files. Its 34 web files and
integrity inventory matched the browser build. All three JVM and ten
Android tooling tests passed. Lint found zero errors and the same WebView
JavaScript and API 33 back callback warnings. The SDK XML compatibility
and Gradle deprecation warnings remain open.

The OSV Maven feed, last modified December 18, 2026 at 06:00 UTC, contained
7,356 records. The local audit found no matching active advisories across
130 build, 14 runtime and two additional unit test coordinates. The report
records the input hashes. It excludes the SDK, operating system and WebView.

The first upgrade probe started before Gradle finished writing the APK.
After the signature and asset checks completed, Chromium loaded the code
87 and 88 assets in separate processes on the Android asset origin.
Automatic and manual checkpoint digests, coverage and navigation matched.
Installation, real WebView behavior, process death, TalkBack and Switch
Access remain unverified on Android hardware.

# The Sand Circle — Android and public release report

Only checks that actually ran are listed. First release: 1.0.0 (version code 1), 2026-12-06.

This report is the record of the first release. 1.0.1 (version code 2) followed the same day with interface fixes only (rules, dice and save format unchanged); what changed for players is in `tools/release-notes/1.0.1.md` and on the release page.

## What ships

- Public repository `VeigaPunk/sand-circle-online`: the tree of `main`, one commit per publish (`tools/publish.sh`).
- Site: https://veigapunk.github.io/sand-circle-online/ (GitHub Pages from `main` at `/`), with the download page at `app/`.
- APK: the single asset `sand-circle.apk` of the latest release; https://github.com/VeigaPunk/sand-circle-online/releases/latest/download/sand-circle.apk always serves the newest build.
- Package `io.github.veigapunk.sandcircle`, minSdk 26, compile/target SDK 36, signed (v2 + v3) with the game's own key; signing certificate SHA-256 `fbc9d977d5c97dd7b088a68ba3b3aae645d33e6a82a465e966fcd298269eaf44`.
- The app bundles exactly the git-tracked runtime files (`index.html`, `client.js`, `logic.js`, `style.css`, `src/`, `assets/`, `assets-src/`): 14 files. Only permission: `VIBRATE` (the game buzzes on heavy blows). No `INTERNET`.
- The app follows the device orientation (`fullUser`): landscape stage or portrait phone layout.

## Web build (before publishing)

Static server serving the tracked tree at `/sand-circle-online/` on port 4305; headless `/usr/bin/chromium` through Playwright.

| Check | Command | Result |
| --- | --- | --- |
| Rules unchanged | `node tests/routes.mjs`, `node tests/fairness.mjs` | output byte-identical to the output before this pass (`cmp`); `PASS`; `logic.js`, `tests/routes.json`, `tests/fairness-report.json` unchanged |
| Syntax | `node --check` on `client.js`, `src/audio.js`, `tools/sync-game.mjs`, `tests/smoke.mjs`; `sh -n` and `shellcheck` on `tools/*.sh` | all clean |
| Smoke 960×540 | `node tests/smoke.mjs --url http://localhost:4305/sand-circle-online/ --size 960x540 --query '?speed=4'` | title → stake → accept twice → seal → fight → result → Verify ("the dice are honest") → continue → walk away; 0 console errors, 0 failed requests; the 5 samples answered 200 from `assets-src/audio/`; `runSelfTests()` 5/5 pass |
| Smoke 390×844 (touch) | same with `--size 390x844` | same route and results; smallest button 44 px; no horizontal overflow |
| Touch only | scratch Playwright walk with taps only, at 390×844 and 844×390 | stake ±1/±10, own secret, reroll, Ladder, Walk away → Stay, accept twice, Verify, Copy seed, Close, Continue, Walk away, end-card Verify, duel with both sides' buttons, Call it a night, Title, How to play comfort toggles (saved), first-bout tips, mute: all by tap; no key hints visible on touch; 0 errors, 0 failed requests |
| OpenGame workspace path | same smoke against a local mirror of the workspace payload at `/api/games/<id>/play/`, with the asset-library sample URLs served under `/motion-api/` | samples requested from the 5 `/motion-api/` URLs only (all 200), none from `assets-src/`; 0 errors, 0 failed requests; Android app link hidden. The live workspace answered those 5 URLs with 200 and byte-identical files (sha256 compared) |
| Download page | `app/` at 390×844 and 1280×800 | renders, 0 console errors, 0 failed requests, no overflow |
| Secrets | `gitleaks dir .`, `trufflehog filesystem .` on `git archive HEAD` | gitleaks: no leaks. trufflehog: 2 unverified "Circle" hits, both false positives (the README's example SHA-256 fingerprint and the pinned certificate fingerprint in `tools/release-apk.sh`, each next to the word "Circle") |

## APK

| Check | Command | Result |
| --- | --- | --- |
| Build | `tools/build-apk.sh` (first run created the signing key) | signed APK, 439 405 bytes |
| Reproducible | built twice from the same tree | identical SHA-256 `604fedbbef18d005d48eed151f149c37f77b53061fcb07dc74e8a6d278258e96` |
| Signature | `apksigner verify --min-sdk-version 26 --verbose` | verifies; v2 and v3 schemes; one signer |
| Badging | `aapt2 dump badging` | package `io.github.veigapunk.sandcircle`, versionCode 1, versionName 1.0.0, minSdk 26, targetSdk 36, compileSdk 36; permissions: `VIBRATE` only |
| Bundled files | `assets/` of the APK vs `git ls-files` of the runtime paths, and git blob ids | same 14 paths, same contents |

## Device (shared emulator `emulator-5554`, AVD medium_phone, Android 16)

| Check | Command | Result |
| --- | --- | --- |
| Install and launch | `device-smoke.sh APK io.github.veigapunk.sandcircle …` | `RESULT: PASS`; 0 WebView console error lines in logcat; screenshots show the portrait title (no Android app link, "They live in this app") and, after the tap, the stake screen with the touch tip |
| Bundled samples, errors, Back, background, rotation | debuggable build of the same tree, driven by `adb input` and the WebView DevTools socket | after a real tap the 5 samples loaded from `https://appassets.androidplatform.net/assets-src/audio/*.mp3`, all 200; 25 requests, none outside the app's asset host; 0 console errors, 0 failed requests. Back at the stake opens the walk-away question, Back again closes it; Back closes Verify; Back on the end card goes to the title; Back on the title sends the app to the background. Home fires `visibilitychange` hidden and returning fires visible (the game suspends and resumes its sound on these); the bout state survived. Rotating to landscape mid-fight resized the page (915×412, landscape stage) without restarting the activity (same pid); back to portrait gave the phone layout again. Verify after the bout: "the dice are honest" |
| Release build rotation | signed APK, rotation lock on, `user_rotation` 1 then 0 while the app is open | `ROTATION_90` landscape stage, then `ROTATION_0` portrait layout; process alive, no fatal exception |

Device settings found (`accelerometer_rotation` 1, `user_rotation` 0) were restored after each run.

## Not verified

- Real phones and tablets, notched screens, real vibration and audible sound (only the requests and decoding paths were observed).
- The game inside the live OpenGame workspace itself: its payload was mirrored locally; the workspace game was not re-synced in this pass.

# The Sand Circle

Staked boxing bouts in a sun-baked sand pit, decided by fair dice you can check yourself.

**[Play in the browser](https://veigapunk.github.io/sand-circle-online/)** · **[Download the Android app (APK)](https://github.com/VeigaPunk/sand-circle-online/releases/latest/download/sand-circle.apk)** · [Latest release](https://github.com/VeigaPunk/sand-circle-online/releases/latest)

## How to play

You never throw a punch. You choose how much to risk, and against whom.

1. **Set your stake** with **−** and **+** (or ↑ and ↓). The rival puts up a stake of their own; the pot in the middle is both together, and the winner takes all of it.
2. **Accept**, then **accept again** when the game asks *Are you sure?* The rival does the same. If either stake changes, every accept resets.
3. **The seal.** Both sides' secret numbers are locked in and the game shows the fingerprint of the dice before the bell.
4. **The bout.** Two fighters with exactly the same health, accuracy and hardest hit swing at the same moment every 0.6 seconds. Every swing shows its damage, zeros included. The first to drop loses; if both drop on the same swing, a sudden-death round starts at 10 health each.
5. **After the knockout**, tap **Verify the dice** to replay the whole fight from the revealed seed, then **Continue** to the next bout.

**Play the ladder** puts you up against four rivals in turn, each betting their own way: Pip Wren only plays for small change, Nell Twice doubles her stake after every loss, Brann Oake walks off after two wins in a row, and Sabine the Sandwarden, the champion, matches anything from 25 up. Empty a rival's bankroll (or watch Brann walk) to climb; beat Sabine once and the circle is yours. **Walk away** at the stake screen to leave with your purse; your purse and your place on the ladder are kept for next time.

**Two players** share one screen: on a keyboard, Left uses W/S and accepts with D, Right uses ↑/↓ and accepts with ←; on a touch screen each player taps the buttons on their own side.

Everything works by touch, mouse or keyboard. **How to play** on the title screen has the comfort options: reduce motion, colour-blind health bars and sound captions. **♪** mutes.

The coins are play coins. They are kept in your browser (or in the app) and nowhere else.

## Checking that a bout was fair

The game cannot change the dice once the bout is sealed, and you can prove it.

- **Before the bell**, the *Secrets sealed* card shows the bout's fingerprint, and the top bar keeps showing its start during the fight. The fingerprint is a SHA-256 hash of the seed: anyone can compute it from the seed, but nobody can work backwards from it to the seed, and no other seed gives the same fingerprint. So the seed, and with it every roll of the fight, was fixed before the first swing.
- **After the knockout**, **Verify the dice** reveals the seed, computes its fingerprint again and puts it next to the one you saw before the bell, then replays the fight from the seed alone and compares every roll and the winner. *The dice are honest* means all three match.
- **Your own number.** The seed is made from both sides' secret numbers. Open **Use your own secret number** at the stake screen and type any number up to 4294967295, so the dice depend on a number only you chose. The rival's number is drawn at random on your device when the bout is sealed.

You do not have to take the game's word for it. **Copy seed** on the verify screen copies a seed such as `sand-circle/v1:1:123:456` (bout number, your number, the rival's number). Its fingerprint is plain SHA-256 of that text, so any SHA-256 tool gives the same value:

```sh
printf '%s' 'sand-circle/v1:1:123:456' | sha256sum
# fa40204b34d26067b7adc51d01046880c7455b20edddea2e61cf22c210de4999
```

Compare it with the fingerprint you saw before the bell. To replay the rolls yourself, from a copy of this repository:

```sh
node -e "import('./logic.js').then(L => console.log(JSON.stringify(L.replayFight('sand-circle/v1:1:123:456'), null, 1)))"
```

The verify screen also spells out the method: the dice are the xoshiro128** generator started from SHA-256 of the seed followed by `|rng`; each swing takes two numbers, the first deciding whether it lands (45 %), the second how hard (1 to 8); every round draws your accuracy, your damage, the rival's accuracy, the rival's damage, in that order.

## Running it yourself

There is no build step and no server code. Serve the folder with any static file server and open it:

```sh
python3 -m http.server 8080
# http://localhost:8080/
```

Checks (with Node.js):

```sh
node tests/fairness.mjs   # 20 000 seeded fights: each side wins half, every fight equals its replay
node tests/routes.mjs     # the recorded reference, losing and idle sessions end as the rules say
```

In the game, `window.__omGame.runSelfTests()` checks the same promises in the browser: identical fighters, simultaneous swings, accepts reset on any stake change, coins never negative, replay equals the original.

## Android app

**[Download sand-circle.apk](https://github.com/VeigaPunk/sand-circle-online/releases/latest/download/sand-circle.apk)**: one tap on the phone downloads the app from the [latest release](https://github.com/VeigaPunk/sand-circle-online/releases/latest); open the file to install it. Nothing has to be built and no computer is needed. It needs Android 8.0 or later. The app is not in the Play Store, so Android asks you to allow installs from your browser the first time; the [download page](https://veigapunk.github.io/sand-circle-online/app/) walks through it and lists the signing certificate's fingerprint for anyone who wants to check the file.

The app is the same game, full-screen, and it turns with your phone: the wide sand pit in landscape, the arena above the stake screen in portrait. It needs no internet connection. Back closes an open panel or the walk-away question, asks before walking away from the stake, returns from the end of a run to the title, and otherwise sends the app to the background without losing the bout.

Building it yourself is only for people changing the app. `android/` is the small native wrapper. `tools/build-apk.sh` builds the signed release APK; it needs JDK 17 or newer, the Android SDK (platform 36 and build-tools) and a signing key described at the top of that script. Only files tracked by git are packed into the APK. `tools/release-apk.sh` publishes the built APK as the latest release of the public repository (`--dry-run` shows what it would do).

## Known issues

- Closing or reloading the page (or Android closing the app in the background) after the seal and before the result loses that bout. Your purse is saved when a bout ends, not while one is running, so the game starts again from the purse you had before that bout's stake, as if it had never been fought.

## Credits and third-party

- Game, art (drawn in code), music and most sound effects (synthesized in code): original to this project.
- Five recorded sound effects in `assets-src/audio/`, made for this game with ElevenLabs sound generation and distributed with it: the crowd murmur (`crowd-bed-loop.mp3`), the crowd's roar (`crowd-roar.mp3`) and gasp (`crowd-gasp.mp3`), the brass fight bell (`bell-ring.mp3`) and the body punch (`body-punch.mp3`). If a file cannot be loaded, the synthesized version of that sound plays instead. `design/assets.csv` lists every asset and where it came from.
- No third-party code or fonts.

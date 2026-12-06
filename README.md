# The Sand Circle

Staked boxing bouts in a sun-baked sand pit, decided by fair dice you can check yourself.

**[Play in the browser](https://veigapunk.github.io/sand-circle-online/)** · **[Download the Android app (APK)](https://github.com/VeigaPunk/sand-circle-online/releases/latest/download/sand-circle.apk)** · [Latest release](https://github.com/VeigaPunk/sand-circle-online/releases/latest)

![A bout in the sand pit: two identical fighters trade blows in front of the crowd, each swing showing its damage](docs/fight.webp)

## How to play

You never throw a punch. You choose how much to risk, and against whom.

1. **Set your stake** with **−** and **+** (or ↑ and ↓). The rival puts up a stake too; the pot in the middle is both together, and the winner takes all of it.
2. **Accept**, then **accept again** when the game asks *Are you sure?* The rival does the same. If either stake changes, every accept resets.
3. **The seal.** Both sides' secret numbers are locked in, and the game shows the fingerprint of the dice before the bell ([what that means](#checking-that-a-bout-was-fair)).
4. **The bout.** Two fighters with exactly the same health, accuracy and hardest hit swing at the same moment every 0.6 seconds. Every swing shows its damage, zeros included. The first to drop loses; if both drop on the same swing, a sudden-death round starts at 10 health each.
5. **After the knockout**, **Verify the dice** replays the whole fight from the revealed seed, and **Continue** takes you to the next bout.

**Play the ladder** puts you up against four rivals in turn, each betting their own way:

| Rival | How they bet |
| --- | --- |
| Pip Wren | Plays for pocket change only: never more than 10 coins. |
| Nell Twice | Puts up 10 and doubles it after every loss to you; wants at least half of it matched. |
| Brann Oake | Matches up to 60, and walks off with his coins if he wins twice in a row. |
| Sabine the Sandwarden | The champion. Matches anything from 25 up. |

Empty a rival's bankroll (or watch Brann walk) to climb; beat Sabine once and the circle is yours. **Walk away** at the stake screen leaves with your purse, and your purse and your place on the ladder are kept for next time.

**Two players** share one screen: on a keyboard, Left uses W/S and accepts with D, Right uses ↑/↓ and accepts with ←; on a touch screen each player taps the buttons on their own side.

Everything works by touch, mouse or keyboard. **How to play** on the title screen has the comfort options: reduce motion, colour-blind health bars and sound captions. **♪** mutes.

The coins are play coins: nothing is bought, sold or cashed out. They are kept in your browser (or in the app) and nowhere else.

<p align="center"><img src="docs/phone.webp" width="640" alt="On a phone: the stake screen with your wager, the pot and the rival's stake, and the verify screen after a bout reading The dice are honest"></p>

## Checking that a bout was fair

A game that rolls its own dice could quietly roll them again when you are winning. This one cannot, and it lets you check.

Think of a sealed envelope. Before the bell the game takes the text that decides every roll of the bout, the **seed**, puts it in an envelope and presses a wax seal on it. You are shown the seal, not the seed. After the knockout the envelope is opened: you see the seed, check that the seal is the one you were shown, and replay the fight from the seed to see that it gives exactly the blows you watched.

In the game:

- **Before the bell**, the *Secrets sealed* card shows the seal: a long code called the bout's **fingerprint**. Its first and last characters stay on screen during the fight. The fingerprint is worked out from the seed by a recipe anyone can repeat but nobody can run backwards: it gives nothing away about the seed, and no other seed produces the same one. Once you have seen it, every roll of the bout is fixed.
- **After the knockout**, **Verify the dice** reveals the seed, works out its fingerprint again and puts it next to the one you saw before the bell, then replays the fight from the seed alone and compares every roll and the winner. *The dice are honest* means all of it matches.
- **Your own number.** The seed is made from two secret numbers, one for each side. Open **Use your own secret number** at the stake screen and type any number up to 4294967295: then the dice depend on a number only you chose. Left alone, your number is one the game drew at random for you; the rival's is drawn at random on your device when the bout is sealed.

### Checking it without the game

You do not have to take the game's word for any of this. **Copy seed** on the verify screen copies a seed such as `sand-circle/v1:1:123:456` (bout number, your number, the rival's number). The fingerprint is the SHA-256 hash of that text, a standard recipe, so any SHA-256 tool gives the same value:

```sh
printf '%s' 'sand-circle/v1:1:123:456' | sha256sum
# fa40204b34d26067b7adc51d01046880c7455b20edddea2e61cf22c210de4999
```

Compare it with the fingerprint you saw before the bell. To replay the rolls yourself, from a copy of this repository:

```sh
node -e "import('./logic.js').then(L => console.log(JSON.stringify(L.replayFight('sand-circle/v1:1:123:456'), null, 1)))"
```

**How the dice are rolled** on the verify screen gives the exact method: the dice are the xoshiro128** generator started from SHA-256 of the seed followed by `|rng`; each swing takes two numbers, the first deciding whether it lands (45 %), the second how hard (1 to 8); every round draws your accuracy, your damage, the rival's accuracy, the rival's damage, in that order.

## Android app

**[Download sand-circle.apk](https://github.com/VeigaPunk/sand-circle-online/releases/latest/download/sand-circle.apk)**: one tap on the phone downloads the app from the [latest release](https://github.com/VeigaPunk/sand-circle-online/releases/latest); open the file to install it. Nothing has to be built and no computer is needed.

- It needs Android 8.0 or later and is under half a megabyte.
- It is not in the Play Store, so Android asks you to allow installs from your browser the first time. The [download page](https://veigapunk.github.io/sand-circle-online/app/) walks through it and lists the signing certificate's fingerprint for anyone who wants to check the file.
- It cannot use the internet: it has no internet permission, and everything it needs is inside it. The one permission it has is vibration, for the buzz on a heavy blow. No ads, no account, nothing collected.
- It is the same game, full-screen, and it turns with your phone: the wide sand pit in landscape, the arena above the stake screen in portrait.
- Back closes an open panel or the walk-away question, asks before walking away from the stake, returns from the end of a run to the title, and otherwise sends the app to the background without losing the bout.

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

Building the Android app is only for people changing it. `android/` is the small native wrapper. `tools/build-apk.sh` builds the signed release APK; it needs JDK 17 or newer, the Android SDK (platform 36 and build-tools) and a signing key described at the top of that script. Only files tracked by git are packed into the APK. `tools/release-apk.sh` publishes the built APK as the latest release of the public repository (`--dry-run` shows what it would do).

## Known issues

- Closing or reloading the page (or Android closing the app in the background) after the seal and before the result loses that bout. Your purse is saved when a bout ends, not while one is running, so the game starts again from the purse you had before that bout's stake, as if it had never been fought.

## Credits and third-party

- Game, art (drawn in code), music and most sound effects (synthesized in code): original to this project.
- Five recorded sound effects in `assets-src/audio/`, made for this game with ElevenLabs sound generation and distributed with it: the crowd murmur (`crowd-bed-loop.mp3`), the crowd's roar (`crowd-roar.mp3`) and gasp (`crowd-gasp.mp3`), the brass fight bell (`bell-ring.mp3`) and the body punch (`body-punch.mp3`). If a file cannot be loaded, the synthesized version of that sound plays instead. `design/assets.csv` lists every asset and where it came from.
- No third-party code or fonts.

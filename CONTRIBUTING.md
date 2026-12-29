# Contributing

Thanks for helping! Bug reports, screen compatibility reports and pull requests are welcome.

## Reporting a bug

Use the *Bug report* template. Include the screen model, the Tizen version, the launcher version (*Settings › Support › About This Screen*) and a photo of any message.

## Making changes

- Read [docs/development.md](docs/development.md) first. The launcher is plain **ES5** JavaScript, with no framework and no build step, because Tizen's web runtime is old.
- Try your change in the PC preview: APL Launcher Setup › Tools › Preview on this PC, or open `launcher/index.html` in Chrome. Use the arrows, Enter (hold it for the app menu), Esc and C.
- Run the checks before opening a pull request:

  ```bash
  python3 tools/check.py
  ```

- For a release, raise the version in `launcher/config.xml` and run `python3 tools/make-build.py --notes "…"`.
- Never commit `launcher/js/keys.local.js`, certificates (`*.p12`) or passwords. `.gitignore` already excludes them.

## Translations

The texts are in `launcher/js/lang-*.js`, one file per language, with the English text as the key. Add every new text to each file you can; `node tools/test-lang.js` lists what is missing.

## Changes made to contribute

The license ([LICENSE](LICENSE)) does not allow changes to APL Launcher or new works based on it. As the one exception, you may copy and change the code, in a fork on GitHub and on your own devices, only to prepare a contribution to APL Launcher and propose it here as a pull request. Such a fork or copy may not be published or shared in any other way: not as an app, not in a store, not on a website.

## Contributor agreement

APL Launcher's source code is visible to everyone and open to contributions, but it may not be republished, in its own form or changed, nor used commercially (see [LICENSE](LICENSE)). APL Launcher itself stays free; only some new features come with the optional Supporter and Lifetime plans, and they pay for its development.

**What contributors bring stays free.** A feature that someone other than its maker took part in is never moved behind Supporter, and neither is anything that was free in version 2.0.0.

So that your contribution can be part of every version of APL Launcher, by opening a pull request you agree to the following:

1. **Your work.** You wrote the contribution yourself, or you have the right to give it under these terms, and it contains nothing under a license that would forbid this (no GPL code).
2. **The license you give.** You grant Knikt (Gero Corp.), the maker of APL Launcher, a perpetual, worldwide, non-exclusive, free, irrevocable license to use, copy, modify, publish, distribute and sublicense your contribution, as part of APL Launcher or of the other apps of the same maker, under the terms of APL Launcher's license or any other terms. The promise above holds for APL Launcher: the feature you contribute is free for everyone who uses it.
3. **You keep your rights.** You remain the author of your contribution and can use it as you wish elsewhere.
4. **No payment, no warranty.** You are not paid for the contribution, and you give it as it is, without warranty.
5. **Credit.** Contributors are named in the release notes of the version that includes their work, in the [README](README.md#contributors), in [THIRD-PARTY.md](THIRD-PARTY.md) and in the launcher itself (*Settings › Support › About This Screen › Contributors*).

If you do not agree with this, please do not open a pull request; an issue describing your idea is just as welcome.

## Versions before 2.1

APL Launcher 1.0.0 to 2.0.0 were published under the MIT License, and those versions keep it. So do the contributions made to them: see [THIRD-PARTY.md](THIRD-PARTY.md).

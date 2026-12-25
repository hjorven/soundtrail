## Description

<!-- What does this PR do? Briefly describe the change. -->

## Type of change

<!-- Check the relevant option(s). -->

- [ ] Bug fix
- [ ] New feature
- [ ] Enhancement / improvement
- [ ] Documentation
- [ ] Refactor (no functional change)
- [ ] Other (describe below)

## Related issue

<!-- Link any related issues. Use "Fixes #123" to auto-close. -->

## How to test

<!-- Steps to check your change locally. -->

1. `pnpm install && pnpm build:web`
2. `python3 -m http.server 8000 -d dist-web` and open http://localhost:8000
3. Connect a source (ListenBrainz needs only a username) and open the page you changed
4. ...

## Checklist

- [ ] `pnpm check` passes (lint, type check, translations, core tests, Spicetify build)
- [ ] `pnpm build:web` builds without errors
- [ ] Checked with every source the change touches (ListenBrainz / stats.fm / Last.fm / Spotify export)
- [ ] No API keys, tokens or personal listening data in the code or screenshots

## Screenshots

<!-- For UI changes, before and after. -->

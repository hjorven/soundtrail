# Soundtrail

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Web app](https://img.shields.io/badge/web-app-blue)](https://hjorven.github.io/soundtrail/)

**Soundtrail** is a browser-based listening statistics dashboard. Open it at **[hjorven.github.io/soundtrail](https://hjorven.github.io/soundtrail/)** — no Spotify desktop app, Spicetify, or local installation required.

> **Beta:** Soundtrail is under active development. Features and saved data formats may change.

## Data sources

Use Soundtrail with the listening history sources available in the app, including:

- **ListenBrainz**
- **stats.fm**
- **Last.fm**
- A Spotify listening-history export

The app runs in your browser. Requests to external services are made when you choose and connect those services; imported history can be used directly in the browser.

## Features

- Explore listening activity and statistics in a browser dashboard
- Connect supported listening services or import your Spotify listening history
- Use the app without installing a desktop client or browser extension

Soundtrail is a web app only. It is not a Spicetify app and does not provide Spotify desktop integrations.

## Development

### Requirements

- Node.js 22 or later
- npm or pnpm

### Setup

```bash
pnpm install
pnpm dev:web
```

The development build is served from `dist-web/`. To create the production-ready static site:

```bash
pnpm build:web
```

To preview the generated files with a static server:

```bash
python3 -m http.server 8080 --directory dist-web
```

GitHub Actions publishes the web build to GitHub Pages when changes are pushed to `main`. Before submitting changes, run:

```bash
pnpm lint
pnpm typecheck
pnpm build:web
```

For repository layout and development notes, see [the documentation](docs/README.md).

## Contributing

Contributions are welcome. For bug reports or feature requests, open an issue on GitHub.

1. Fork the repository.
2. Create a focused feature or fix branch.
3. Run the checks listed above.
4. Describe behavior changes and include screenshots for UI work.

## Credits and source

Soundtrail's source is based on [Xndr2/listening-stats](https://github.com/Xndr2/listening-stats), an MIT-licensed project. Soundtrail is an independent browser app; the reference project is credited here as a source, not presented as another way to install or run Soundtrail.

## License

This project is distributed under the [MIT License](LICENSE).

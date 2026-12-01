# Changelog

## Soundtrail beta

Soundtrail is currently distributed as a beta fork of the Listening Stats project.

### Improvements

- Rebranded the project and hosted browser app as **Soundtrail**.
- Supports the browser-hosted dashboard from GitHub Pages.
- Includes Linux, macOS, and Windows installation scripts for Spicetify.
- Provides local, stats.fm, and Last.fm listening data sources.
- Includes listening-history import, JSON/CSV backup, playlists, trends, and share cards.

### Development notes

- Desktop and browser builds use separate entry points.
- The browser build is configured for static hosting and does not include desktop tracking or Spotify-only integrations.
- Generated build directories should not be treated as source files.

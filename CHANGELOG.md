# Changelog

All notable changes to herdr-nebula are listed here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- First version: the `nebula` layout, its mods (`mods/nebula-*`), wallpapers, theme, keys and tests, as described in README.md.
- Changes: stage and unstage each file with its box, Stage all and Unstage all next to Stash; tooltips on Wrap, Graph and Commit.
- Changes: discard every change to one file (undo arrow on the hovered or open row), after a confirm.
- Changes: `Split` shows the diff side by side when the diff is at least 760px wide, otherwise in one column.

### Changed

- Changes: Commit commits only the staged files when there are any; with nothing staged it still commits every change.

### Fixed

- Files on Windows: folders whose path has a space or an apostrophe failed to list ("path not found"), and names with umlauts or other non-ASCII characters came out garbled.

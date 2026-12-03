# Changelog

All notable changes to herdr-nebula are listed here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [1.1.0] - 2026-12-03

### Added

- The closing effect also plays when you close the space you are looking at (after confirming); then the whole space closes. Another space still closes at once, and Settings → Look → Closing effect switches it off with the rest.

## [1.0.0] - 2026-12-03

### Added

- First version: the `nebula` layout, its mods (`mods/nebula-*`), wallpapers, theme, keys and tests, as described in README.md.
- Changes: stage and unstage each file with its box, Stage all and Unstage all next to Stash; tooltips on Wrap, Graph and Commit.
- Changes: discard every change to one file (undo arrow on the hovered or open row), after a confirm.
- Updates on Windows too: the layout's update check and apply copy with PowerShell where there is no `sh`.
- Changes: a pull request button right of Push. It pushes what isn't pushed yet and opens the create page on GitHub or Azure DevOps (from `origin`) for the current branch.
- Changes keys: `space` stages or unstages the shown file, `r` discards its changes (after the confirm), `c` goes to the commit message.
- Changes: `Split` shows the diff side by side when the diff is at least 760px wide, otherwise in one column.

### Changed

- Changes: the sync row's buttons have Kanagawa colours instead of grey: Fetch orange, Pull blue, Push green, PR violet, Stage/Unstage aqua, Stash/Pop yellow; the stage boxes are aqua too.
- Changes: Commit commits only the staged files when there are any; with nothing staged it still commits every change.

### Fixed

- The discard confirm took no keyboard, so only the mouse worked. It is now a `nebula-dialog` confirm: `d` or `Enter` discards, `c` or `Esc` cancels (D and C underlined), and the keyboard goes back to Changes.
- Changes was slow where starting a process is slow (Windows with a virus scanner): a refresh ran seven git calls one after another (about 5 s measured), staging waited for it, and keys pressed meanwhile were dropped. Now a refresh is three calls side by side (about 1 s), the box changes at once, staging keys queue, and the view polls every 5 s only while shown (instead of every 10 s, hidden or not).
- Opening Files, Changes, DevOps or GitHub with the mouse left the keyboard in the terminal; now it goes to the panel, as with the section keys, and back to the terminal when the panel is closed.
- Changes: `j`/`k`, arrows and `g`/`G` move through the files (they did nothing).
- Files on Windows: folders whose path has a space or an apostrophe failed to list ("path not found"), and names with umlauts or other non-ASCII characters came out garbled.

[Unreleased]: https://github.com/he-d/herdr-nebula/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/he-d/herdr-nebula/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/he-d/herdr-nebula/releases/tag/v1.0.0

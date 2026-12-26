# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.6] - 2026-12-23

### Changed

- Mobile: trying to close a pinned tab no longer unpins it — it is ignored, with a short
  notice ("已锁定：先解锁再关闭"). Unpin first, then close.

## [1.0.5] - 2026-12-23

### Changed

- Mobile pinned marker: only a small 🔒 after the note title instead of "🔒 已锁定".

## [1.0.4] - 2026-12-23

### Fixed

- On mobile the tab switcher's swipe-to-close calls `closeTab` without checking `pinned`,
  so a locked tab could still be closed. Wrapped `mobileTabSwitcher.closeTab`, and added a
  last-resort guard on `WorkspaceLeaf.detach` (mobile only): detaching a pinned leaf now
  unpins it instead of closing.

## [1.0.3] - 2026-12-23

### Fixed

- On mobile, a pinned (locked) tab could still be closed: Obsidian's own `workspace:close`
  command only protects pinned tabs on desktop (`!isPhone && pinned ? unpin : detach`).
  The plugin now wraps that command so on mobile closing a pinned tab unpins it instead —
  same as desktop.

## [1.0.2] - 2026-12-23

### Fixed

- Android with the new native interface (1.16) could not show the red color: the header
  buttons are drawn by the native layer, so CSS on the DOM button does nothing (the icon
  itself still switches to a lock). Added a DOM-rendered marker instead — while a note is
  pinned, its title gets a red "🔒 已锁定" suffix on mobile / native chrome. Desktop unchanged.

## [1.0.1] - 2026-12-23

### Fixed

- Obsidian 1.16 no longer refreshed the icon. The view's More options button is now inserted
  into the DOM later (after `layout-change` has fired), so the plugin stamped nothing on it and
  the lock icon never appeared. Added a `MutationObserver` that refreshes as soon as a
  `.view-action` button shows up — fixes the missing icon after opening a note in an empty tab,
  and on mobile.

## [1.0.0] - 2026-10-24

### Added

- Show a lock icon in the note's more options button while the note is pinned.
- Color the button red while pinned, so the state is visible at a glance on mobile.
- Restore the original icon and color when the note is unpinned or the plugin is unloaded.
- English and Chinese documentation.

### Notes

- This plugin does not lock or protect anything. It only makes Obsidian's built-in
  pinned state visible. Obsidian calls this feature **Pin** in English and **锁定** in Chinese.

[1.0.0]: https://github.com/nicholaskj/pin-indicator/releases/tag/1.0.0

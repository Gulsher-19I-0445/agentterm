# Agents end with the app unless the user keeps them running
status: accepted
basis: stated
governs: app/main.js, app/lib/sessions.js, app/lib/settings.js, app/host/**
date: 2026-12-24

Source: specs/decisions.md, 2026-12-24, "Agents end when the app closes or crashes. Keeping them running (A5) is a setting, off by default".

Reason given: the owner's decision. Agents must not spend tokens unless the user asked for it.

Rejected: agents always running on (0002), because they could spend tokens unseen (commit f5d6b6f).

Follows from it: `keepAgentsRunning` defaults to false. The host ends its PTYs when its last client goes, unless it was told `keepRunning`, which is what covers a crash. The status bar must say so while the setting is on. The session-lifetime skill checks this in every order of events.

# Plain terminal mode always works by itself
status: accepted
basis: stated
governs: app/lib/**, app/host/**
date: 2026-12-22

Source: CLAUDE.md, Architecture rules, and feature_map.json `architecture_notes`: PTY mode is the default and the fallback. ACP (E1) and hooks (E2) only add precision.

Reason for the rule and rejected option: not given.

Follows from it: no feature may need hooks or an adapter in order to work. The hook server failing to start is logged and sessions go on.

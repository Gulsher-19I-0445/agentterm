# Contributing to AgentTerm

The app is in `app/`. Its [README](app/README.md) describes the layout, and [`specs/decisions.md`](specs/decisions.md) records why things are the way they are.

## Run the tests

In `app/`, run the two suites one after the other. Together they overload the computer and time out.

```
npm test
npm run test:app
```

`test:app` drives the real app on a hidden desktop. Both suites wait on real processes, so close games and other heavy programs first.

## Pick up a feature

[`feature_map.json`](feature_map.json) is the source of truth for scope, priorities, dependencies and acceptance criteria. If another document disagrees with it, the feature map wins.

1. Choose a feature from the earliest unfinished milestone whose `depends_on` features are ready.
2. Set its `status` to `in_progress`.
3. Build against its `acceptance` list.
4. After you verify every criterion, set `passes` to `true` and `status` to `done`.
5. Update the `updated` date, and the main README if the current state or roadmap changed.

| Field | Values |
|---|---|
| `priority` | `must`, `should`, `later` |
| `effort` | `S` (days), `M` (1-2 weeks), `L` (3+ weeks) |
| `status` | `todo`, `partial`, `in_progress`, `done` |

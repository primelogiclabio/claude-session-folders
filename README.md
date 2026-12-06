# session-folders

Claude Code mod: a pane listing every folder the session can reach, the start
folder and each added folder, with its git branch; adds folders through
`/add-dir`, or in the desktop app through the app's own folder access.

**Status:** in development, not released yet. Install steps come with 0.1.0.

## Requirements

- Claude Code 2.1.335 or newer (the mod API it builds on)
- git, to read each folder's branch

## Develop

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

## License

MIT, see [LICENSE](LICENSE).

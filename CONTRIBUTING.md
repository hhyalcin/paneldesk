# Contributing

Issues and pull requests are welcome, in English or Turkish. For larger changes, open an issue first.

## Setup

```
npm ci
npx install-electron
npm start
```

## Before a pull request

```
npx tsc --noEmit
npm test
npm run build
```

- Add a test for new logic (`test/`).
- User-facing text goes through `t('English', 'Türkçe')` from `src/renderer/i18n.ts`; static HTML uses `data-tr` attributes.
- Code comments are currently in Turkish; English comments are fine too.
- Do not add a dependency without a clear need.
- `src/renderer/rooms.ts` and `src/renderer/office/` are generated: run `npx electron scripts/rooms.mjs`.

Report security problems privately, see [SECURITY.md](SECURITY.md). Contributions are licensed under the [MIT License](LICENSE).

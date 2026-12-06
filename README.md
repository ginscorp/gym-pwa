# Gym 0.2.0

[Русский](README.ru.md)

Gym is a workout journal with templates, sets, history, progress charts and CSV reports. The source release starts with an empty journal and five example exercises. Browser data is kept in IndexedDB and a local SQLite database. The interface is currently in Russian.

## Start

Use Node.js 26. From the project directory run:

```sh
npm start
```

Open [the local journal](http://127.0.0.1:5188/). The launcher builds the PWA assets and creates a journal in `local-state/` on first use. Later launches reuse it. The server binds to loopback and starts a local browser session when you open the page. Use it on a trusted personal computer. Use `npm start -- 5189` to choose another port.

This edition includes workout tracking and local analysis. PDF export, the original private catalog, optional imports and hosted sign-in are outside this source edition. GitHub provides source archives.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Verification](VALIDATION.md)

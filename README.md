# Gym 0.4.0

[Русский](README.ru.md)

![A local workout journal with templates, set tracking and progress reports.](docs/assets/hero-en.png)

[Start](#start) · [Screenshots](#screenshots) · [Source release](https://github.com/ginscorp/gym-pwa/releases/tag/v0.4.0)

Gym is a workout journal with templates, sets, history, progress charts and CSV reports. The source release starts with an empty journal and five example exercises. Browser data is kept in IndexedDB and a local SQLite database.

## Features

Switch between **Amber** and **Titan**, choose a light or dark palette, and select English or Russian in Settings. A fresh install opens in dark Amber with Russian labels. Your choices stay in this browser.

The first set can reuse your note from the last workout. Tap a previous set to copy its weight, repetitions and note. You can undo the note replacement. Effort stays specific to the new set.

Correct a set without resetting the rest timer, see which entries are pending and explore training volume by month, week or session. The journal and reports show recent activity and totals first. The browser can fetch just the latest changes from the same local server.

- On mobile, today’s sets share one card. Tap a row to reuse its values, the pencil to edit, or the bin to delete with confirmation.
- Start from the included demo template and switch exercises during a workout.
- Record weights and repetitions, review history, and export reports as CSV.
- Stop the rest countdown directly from the workout bar. The countdown is green while running and amber when idle.
- Keep the journal in local SQLite and browser IndexedDB.

## Start

Use Node.js 26. Run this command from the project directory.

```sh
npm start
```

Open [the local journal](http://127.0.0.1:5188/). The launcher builds the PWA assets and creates a journal in `local-state/` on first use. Later launches reuse it. The server binds to loopback and starts a local browser session when you open the page. Use it on a trusted personal computer. Use `npm start -- 5189` to choose another port.

This edition includes workout tracking and local analysis. PDF export, the original private catalog, optional imports and hosted sign-in are outside this source edition. GitHub provides source archives.

## Screenshots

The gallery shows Gym 0.2.0 with synthetic data.

<table>
<tr>
<td align="center" width="50%"><strong>Start a workout from a template</strong><br><br><a href="docs/assets/journal.png"><img src="docs/assets/journal.png" width="360" alt="Start a workout from a template"></a></td>
<td align="center" width="50%"><strong>Record weight, reps and completed sets</strong><br><br><a href="docs/assets/workout.png"><img src="docs/assets/workout.png" width="360" alt="Record weight, reps and completed sets"></a></td>
</tr>
</table>

## License and contributions

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Verification](VALIDATION.md) · [AGENTS.md](AGENTS.md)

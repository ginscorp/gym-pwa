# Gym 0.2.1 validation

Tested on macOS with Node.js 26 in Chromium and WebKit. Starting with an empty SQLite journal, the browser checks started a demo workout, used the rest timer, saved a synthetic set, and reloaded the page. The rest clock showed green during the countdown and amber after stopping. The browser made no requests to external origins in these checks.

The Chromium run also applied the service worker update from 0.2.0 and verified that the earlier test set stayed in the journal. Hosted authentication and physical phones are outside this source edition's test scope.

# Gym 0.3.1 validation

Run with Node.js 26 in a fresh folder. Verify the empty local journal and five demo exercises. Start a template, start and stop rest, record a set, then correct the repetitions during rest. Check that the countdown continues. Stop it, reload and verify that the corrected set appears only once.

For an upgrade test, first save a synthetic set with 0.3.0, finish the session and reload. Stop the local server, replace the source files, keep local-state and use the same port and browser profile. Apply the offered update and check the version in Settings and the saved set in the journal.

Test targets are Chromium at 1440 × 900 and WebKit at 390 × 844. Loopback only. These checks do not cover a physical iPhone, hosted authentication or external servers.

At mobile widths of 375, 390 and 440 CSS pixels, save two sets. Check that the edit and delete icons are centered in 44 × 44 buttons. Tap a row to refill the form. Edit a set, confirm a deletion and reload to check the remaining set.

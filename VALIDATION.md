# Gym 0.2.0 validation

The portable source edition was tested on macOS with Node.js 26 and Chromium using an empty database. A fresh start opened the journal, initiated a synthetic workout, saved a set and reloaded the page with the service worker active. The saved set was checked in the local test database. No external origin requests were observed in that browser run. Hosted authentication, private imports and physical-phone acceptance are outside this edition's test scope.

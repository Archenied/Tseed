# Tseed

A clean typing test that runs in the browser.

**Play:** https://archenied.github.io/Tseed/

## Features

- 200 random passages, shown on one long line that slides as you type
- Every letter is a box: **green** when right, **red** when wrong (the red box shows the letter you typed)
- Backspace fixes mistakes, Ctrl+Backspace deletes a word
- Test time: 15 / 30 / 60 / 120 seconds, custom, or unlimited (finish the passage)
- Live WPM is hidden while you type, unless you turn it on in Settings
- Results: WPM, PB, accuracy, actual accuracy (every wrong key counts, even fixed ones), wrong letters
- **Shadow PB**: a shadow types the same passage under your line at your PB speed
- Speed effects: 100+ WPM line shakes, 150+ screen shakes, 200+ rainbow text, 300+ wild letters
- **No movement** setting turns off every effect and animation
- Settings and PB are saved only if you accept cookies (browser storage, nothing is sent anywhere)

## Keys

| Key | Does |
| --- | --- |
| Tab | new passage |
| Esc | restart the same passage |


On the results screen you click **Next test** or **Retry passage** (keys can't skip your results by accident).

Plain HTML, CSS and JavaScript. No build step, no tracking.

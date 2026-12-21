# SAK Tasks

![PWA](https://img.shields.io/badge/PWA-installable-22c8f0) ![Offline](https://img.shields.io/badge/works-offline-3ddc97) ![License](https://img.shields.io/badge/license-MIT-blue)

**A fast, offline to-do list you install on your Android phone, with reminder notifications.**

## What is it?

SAK Tasks is a Progressive Web App (PWA): one small folder of static files that installs from Chrome like a native app. Your tasks live on your device, so there is no account, no server and nothing to pay for.

Built for a daily outreach routine: add the DM, call and meeting blocks you need to hit, set a reminder time, and tick them off.

## Features

- **Top 3 for today:** pick three must-win tasks; a fourth is blocked on purpose
- **Outreach scorecard:** tap-to-count DMs, replies, calls and second meetings against daily targets, with a DM streak and a 7-day chart
- **Focus timer:** 50/10 by default (editable), started from any task, with focus minutes logged per task and per day
- **Morning and evening prompts:** a notification to pick your Top 3, and a 2-minute review that sets tomorrow's Top 3
- Add tasks with an optional reminder date and time
- Repeat reminders: daily, weekdays or weekly (ticking one off rolls it to the next occurrence)
- Export and import a JSON backup
- Works offline after the first load
- Installs to the home screen, full screen, no browser bar
- Open / Done / All views and an open-task counter
- No tracking, no dependencies, no build step

## Demo

Host the folder (see below) and open the link in Chrome on Android.

## Quick start

1. Create a new GitHub repository and upload every file in this folder to its root.
2. Go to **Settings → Pages**, choose branch `main`, folder `/ (root)`, and save.
3. After a minute, open `https://<your-username>.github.io/<repo-name>/` in **Chrome on your Android phone**.
4. Tap **Install** on the banner (or the Chrome menu → **Install app**).
5. Open the installed app and tap **Enable alerts**, then allow notifications.

Service workers need HTTPS, so opening the files straight from your phone storage will not work. GitHub Pages, Netlify and Cloudflare Pages all provide HTTPS for free.

## Updating the app

1. Replace the changed files in your GitHub repo (upload and commit).
2. Wait about a minute for GitHub Pages to redeploy.
3. Open the app on your phone. It fetches the new files when online and keeps working offline otherwise.

Your tasks, scores and reviews are stored on the phone, so updates do not erase them. Keep the same repo name and link, because a different link is a different app with empty storage. Use **Review → Export backup** before big changes.

## Usage

```text
Type a task → (optional) pick a date and time → (optional) pick a repeat → Add
Tap the box to complete it. Tap × to delete it.
```

## Notifications: what to expect

| Situation | Result |
|---|---|
| App open or in the recent apps list | Reminder fires on time |
| App closed, installed, notifications allowed | Chrome may wake the app periodically (about every 15 minutes or longer) and fire missed reminders. Timing is controlled by Chrome and Android battery settings |
| App closed and you need exact-time delivery | Needs a small push server (Web Push with VAPID keys). The service worker already handles `push` events, so this can be added without changing the app |

For best results on Android, set the app's battery usage to **Unrestricted** (App info → Battery).

## Contributing

Issues and pull requests are welcome. The whole app is `index.html`, `app.js` and `sw.js`, so it is easy to read and change.

## Hosted version

Self-hosting on GitHub Pages is the intended setup. There is no paid tier.

## Community

Questions and ideas: open an issue in the repository.

## Integrations

None yet. Planned: export to CSV, sync to Google Sheets, and server push for exact-time reminders.

## Philosophy

One job, done well. Your data stays on your device, the app stays small, and it keeps working without a connection.

## Open source vs paid

Everything here is open source. There is no paid version.

## Contributors

Created by Syed Ahmed Kabir Hashmi (SAK Hashmi).

## License

MIT

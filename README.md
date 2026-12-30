<img src="icon-180.png" width="90" alt="Glam Book icon">

# Glam Book

A booking app for freelance makeup artists. It keeps your jobs, clients, money, packing list and reminders on your iPhone. There is no account to create.

**Open the app: https://hajie02.github.io/glam-book/**

## Install on iPhone

You need iOS 17.5 or later. Glam Book is not in the App Store. You add it from Safari.

1. Open **https://hajie02.github.io/glam-book/** in **Safari**.
2. Find **Share** (a square with an arrow pointing up). If you don't see it, tap the **•••** or **three lines** button next to the address bar, then tap **Share**.
3. Tap **Add to Home Screen**. If it is not listed, scroll down or tap **View More**.
4. If you see **Open as Web App**, leave it on. Tap **Add**.
5. Close Safari and open **Glam Book** from its icon on your Home Screen.

**Add your clients only after step 5.** Safari and the installed app save data separately, so anything you type in Safari will not appear in the app.

## Set it up

1. Enter your name, or tap **Skip**. A short tour shows you around.
2. For alerts, go to **Settings → Notifications**, turn on **Reminders and Jobs**, and tap **Allow**.
3. Tap **+** on Home to add your first job.

## Back up your data

Your clients, jobs and notes are stored only on your phone. If you lose the phone or delete the app, they are gone unless you have a backup.

- **Save:** go to **Settings → Backup → Save Backup** and keep the file somewhere safe, such as iCloud Drive. It contains client details, so keep it private.
- **Move to a new phone:** install Glam Book there, then use **Settings → Backup → Restore Backup** and choose the file. This replaces whatever is already in the app on that phone.

## What it does

- **Home:** today's jobs, upcoming bookings, notes and reminders
- **Clients:** skin type, allergies, past looks and photos
- **Money:** what you collected, spent and earned each month, and who still owes you
- **Kit:** a packing list for your next job
- **Coffee:** a map of coffee shops near you
- **Ask Glam Book:** answers questions about your bookings

## Privacy

Your records are not uploaded to an account or database. Some features send limited information when you use them:

- **Notifications:** the times of your alerts, not client names or notes
- **Address suggestions:** what you type in a job's Address field
- **Coffee map and routes:** your location, to find shops and directions
- **Online Chat (off until you turn it on):** what you type, when the app can't answer by itself. Names, phone numbers, addresses and allergies you saved are replaced with labels first. A name you have not saved is sent as typed.

## Something not working?

| Problem | Try this |
| --- | --- |
| No **Add to Home Screen** | Make sure you are in Safari, not a browser inside Messenger, Facebook or Instagram. |
| Notifications won't turn on | Open Glam Book from the Home Screen icon, not Safari. Then check **iPhone Settings → Notifications → Glam Book**. |
| My clients are missing | You may have added them in Safari. Open the link there, save a backup, then restore it in the installed app. |
| Coffee map is empty | Check your internet and allow location access. |

## Run it on a computer

For developers. There is nothing to build. With Git and Python 3 installed:

```sh
git clone https://github.com/Hajie02/glam-book.git
cd glam-book
python3 -m http.server 8000
```

Then open http://localhost:8000. The notification and chat server is not included in this repository.

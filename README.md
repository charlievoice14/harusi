HARUSI — GITHUB PAGES + AUTOMATIC SMS

PART 1 — PUT THE APP ON GITHUB PAGES (free)
 1. Create an account at github.com (on iPhone use Safari; tap "aA" > Request Desktop Website for the upload screens).
 2. Tap + > New repository. Name: harusi. Public. Tick "Add a README file". Create.
 3. Add file > Upload files. Select ALL 7 files from this zip (index.html, manifest.webmanifest, sw.js,
    icon-180.png, icon-192.png, icon-512.png, HOW-TO-INSTALL.txt). Tap Commit changes.
 4. Settings > Pages > Source: "Deploy from a branch" > Branch: main, folder: / (root) > Save.
 5. Wait 1–2 minutes. Your app: https://YOUR-USERNAME.github.io/harusi/
 6. On iPhone: open that link in Safari > Share > Add to Home Screen > Add.

UPDATING LATER: upload the new index.html (and sw.js) to the same repository. The app refreshes next time it opens online.

PART 2 — AUTOMATIC SMS (Beem Africa + Cloudflare Worker, both have free sign-up; SMS credits are paid)
 A. Beem Africa (beem.africa)
   1. Create an account, buy a small SMS bundle.
   2. Request a Sender ID (e.g. HARUSI). Approval takes some days; until then the default sender works.
   3. Profile > Authentication information: copy the API Key and Secret Key.
 B. Cloudflare Worker (dash.cloudflare.com, free plan)
   1. Workers & Pages > Create > Create Worker > name it harusi-sms > Deploy.
   2. Edit code > delete everything > paste harusi-sms-worker.js > Deploy.
   3. Worker > Settings > Variables and Secrets > Add:
        BEEM_API_KEY     (Secret)  your Beem API key
        BEEM_SECRET_KEY  (Secret)  your Beem secret key
        APP_TOKEN        (Secret)  a long password you invent, e.g. 28 random letters and numbers
        SENDER_ID        (Text)    INFO, or your approved name e.g. HARUSI
        ALLOWED_ORIGIN   (Text)    https://YOUR-USERNAME.github.io
      Deploy again.
   4. Copy the worker address, e.g. https://harusi-sms.yourname.workers.dev
 C. In Harusi (the installed app on your iPhone)
   Settings > Automatic SMS > paste the worker address and APP_TOKEN > Save > Send test SMS > Check balance.

HOW SENDING WORKS
 - Messages and reminders with channel "SMS" go out automatically, personalised with {name} and {balance}.
 - "Schedule for later" SMS is handed to Beem, so it goes out even if your phone is off.
 - Repeating reminders (e.g. every Monday 08:00) send when the app is open at or after that time.
 - Emojis and special symbols are removed (SMS limit). 160 characters = 1 SMS part per person.

BACKUP: Harusi > Settings > Download full backup (save to iCloud Drive). Data lives on the phone.

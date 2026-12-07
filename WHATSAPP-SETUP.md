# Harusi — WhatsApp setup

Harusi sends everything on WhatsApp. Each kind of message has its own tap-to-reply buttons, and the answers update the app by themselves.

| Message | Reply buttons | What Harusi does with the answer |
|---|---|---|
| RSVP invitation | Nitahudhuria · Sitaweza kuja · Bado sijajua | Updates the guest's RSVP. A "yes" is followed by "Mtakuwa watu wangapi?" and the number they pick is saved. |
| Contribution reminder | Nimelipa · Nitalipa baadaye · Nipigie simu | "Nimelipa" asks for the transaction ID and flags the contributor as **Check payment** (nothing is counted until you record it). "Baadaye" asks when. "Nipigie" creates a call task. |
| Meeting reminder | Nitahudhuria · Sitaweza | Builds the attendance list on the meeting. |
| Task reminder | Nimemaliza · Inaendelea · Nahitaji msaada | Ticks the task off or marks it in progress. "Msaada" asks what they need and puts it in the task notes and your inbox. |
| Announcement | Nimepokea | Shows who confirmed they received it. |
| Wedding-day instructions | Nimepokea · Nina swali | Questions land in your inbox. |
| Vendor confirmation | Nimethibitisha · Tuongee kwa simu | Marks the vendor "Confirmed on WhatsApp" or creates a call task. |

People can also type their answer ("1", "2", "ndiyo", "hapana", "nimelipa") instead of tapping. Any other message they send arrives in **Messages › Inbox**, where you can reply within 24 hours.

**Without the setup below,** Harusi still works: each message opens in your own WhatsApp with numbered reply options, and you tap the answer each person gave so Harusi updates itself.

---

## What you need

- A phone number for the wedding that is **not** currently used on WhatsApp or WhatsApp Business (a new SIM is simplest). It must be able to receive an SMS or call once, for verification.
- A Facebook account, to create a free Meta Business portfolio.
- A free Cloudflare account.
- A payment card in Meta for message charges. Meta bills per template message sent, at its published rate for Tanzania. Replies and follow-ups within 24 hours of the person's last message are free.

You can test everything first with Meta's free test number, which can message up to 5 phone numbers you register.

## Part 1 — Meta (WhatsApp Cloud API)

1. Go to **developers.facebook.com** › My Apps › **Create app**. Choose the WhatsApp use case ("Connect with customers through WhatsApp") and link or create a business portfolio.
2. In the app, open **WhatsApp › API Setup**. Note the **Phone number ID** and the **WhatsApp Business Account ID**. To test first, add your own number under "To" as a recipient.
3. To use the wedding number: in **WhatsApp Manager › Phone numbers › Add phone number**, enter the display name (for example "Harusi Neema & Baraka") and verify the number by SMS. Use the new number's Phone number ID from then on.
4. Add a payment method in WhatsApp Manager (account settings › payment methods).
5. Create a permanent access token: **business.facebook.com › Settings › Users › System users › Add** (role Admin). Click **Assign assets** and give it full control of your app and your WhatsApp account. Then **Generate new token** with the permissions `whatsapp_business_messaging` and `whatsapp_business_management`, expiry **Never**. Copy it somewhere safe.
6. Copy the **App secret** from the app's **App settings › Basic**.

Meta's menu names change from time to time; if something is named slightly differently, look for the closest match.

## Part 2 — Cloudflare (the gateway)

1. **dash.cloudflare.com › Storage & Databases › D1 › Create database**. Name it `harusi-wa`.
2. **Workers & Pages › Create › Create Worker**. Name it `harusi-wa`, then **Deploy**.
3. **Edit code**, delete everything, paste the contents of `gateway/harusi-whatsapp-worker.js`, then **Deploy**.
4. Worker **Settings › Bindings › Add › D1 database**. Variable name `DB`, database `harusi-wa`.
5. Worker **Settings › Variables and Secrets**, add:

   | Name | Type | Value |
   |---|---|---|
   | `WA_TOKEN` | Secret | the permanent token from Part 1, step 5 |
   | `WA_PHONE_ID` | Text | Phone number ID |
   | `WA_WABA_ID` | Text | WhatsApp Business Account ID |
   | `WA_APP_SECRET` | Secret | App secret |
   | `WA_VERIFY_TOKEN` | Secret | a word you make up, e.g. `harusi-webhook-2027` |
   | `APP_TOKEN` | Secret | a long password you make up (20+ letters and numbers) |
   | `ALLOWED_ORIGIN` | Text | `https://charlievoice14.github.io` |
   | `REPLY_LANG` | Text | `sw` (or `en`) |

   Deploy again. Copy the worker address, e.g. `https://harusi-wa.yourname.workers.dev`.

## Part 3 — Connect Meta to the gateway (so replies come back)

1. In the Meta app, open **WhatsApp › Configuration › Webhook › Edit**.
2. Callback URL: `https://harusi-wa.yourname.workers.dev/webhook`. Verify token: the same `WA_VERIFY_TOKEN`. Click **Verify and save**.
3. Under **Webhook fields**, subscribe to **messages**.

## Part 4 — Connect Harusi

1. Open Harusi on your iPhone › **Settings › WhatsApp**.
2. Paste the worker address and your `APP_TOKEN`. Choose the message language and enter your own number as the test number. Tap **Save**.
3. Tap **Check connection**: it shows the business name and number.
4. Tap **Create message templates**. Harusi submits all 7 templates to Meta. Approval usually takes minutes, sometimes up to a day.
5. Tap **Check connection** again until all show **APPROVED**, then **Send test**. Tap the button in the message you receive; the reply appears in **Messages › Inbox** within 30 seconds.

## Good to know

- Replies are collected every 30 seconds while Harusi is open, and every time you open it. The gateway keeps them safely until then, so nothing is lost while your phone is off.
- "Send later" messages and repeating reminders go out when Harusi is next open at or after the chosen time.
- To use English instead, switch the language in Settings and tap **Create message templates** again (English templates are separate).
- If Meta rejects a template, Check connection shows the reason. Tell Claude the reason and the template can be adjusted.
- Until your business is verified, Meta limits how many people you can message per day. Verify the business in Meta Business Settings before large RSVP sends.

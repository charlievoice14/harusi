# Harusi Wedding Website Builder — technical documentation

Phase 1 of the "EVENTLY Wedding Website Builder" spec, built into the existing Harusi app.
The existing backend was kept: a Cloudflare Worker (`gateway/`) with a D1 database and KV storage. Firestore was not used, by decision.

## Parts

| Part | File | Who uses it |
|---|---|---|
| Public website renderer | `w/index.html` | Guests (no account). `?s=<address>` opens a site, `&k=<token>` opens a personal invitation |
| Builder (editor) | `w/edit.html` | JRarts (admin, APP_TOKEN) and each couple (site ID + site password) |
| Shared engine | `w/engine.js` | Templates, section types, starter content, design merge, translation scan. Used by both pages |
| Drawn decorations | `w/art.js` | Seal, florals, leaves, kitenge pattern, filigree, icons, map art. Original drawings only |
| API | `gateway/sites.js` | Imported by `gateway/harusi-whatsapp-worker.js` |
| App link | `index.html` (Settings › Wedding website) | Sends Harusi guests to a site and pulls RSVPs back |

The renderer and editor are separate pages. The editor previews the real renderer in an iframe through `postMessage`, restricted to the same origin.

## Data model (D1 tables, created automatically)

Every table except `w_sites` carries `site_id`. Every query filters on the site ID taken from the URL, never from the request body.

| Table | Holds |
|---|---|
| `w_sites` | id (12 chars), slug (unique), name, key_hash (SHA-256 of the site password), status (`draft` / `published` / `scheduled` / `unpublished`), draft JSON, rev (optimistic lock), published JSON, pub_version, publish_at, pass_hash, noindex, og |
| `w_links` | (site_id, token) → guest ref, first name, label, seats, invited functions, revoked |
| `w_rsvps` | (site_id, token) → RSVP JSON, edit count (max 30) |
| `w_opens` | (site_id, token) → first / last open, count (one count per 30 min) |
| `w_views` | (site_id, day, lang) → visits |
| `w_uniques` | (site_id, day, hash) → unique-visitor estimate. The hash is SHA-256 of site + day + IP + user agent, truncated; raw IPs are never stored |
| `w_wishes` | guest wishes, hidden flag, hashed sender for rate limits |
| `w_media` | file records: kind, mime, size, name. The bytes are in KV `MEDIA` under `s/<site>/<id>` |
| `w_events` | feed for the Harusi app: RSVPs, opens, wishes, publishes |

### Site content (stored as the draft / published JSON)
`{ v:2, template, design{colors,fonts,buttons,deco,texture,opening,anim,envelope,seal}, lang{default,both}, n1, n2, date, time, city{sw,en}, hashtag, music{id}, opening{initials,title{},enter{}}, events[{id,icon,name{},date,time,end,venue,addr,map,photo,note{}}], rsvp{deadline,diets[]}, contacts[], sections[{id,type,on,layout,bg,…fields}], private{guests[],share{}} }`

- Every visible text is an `{sw, en}` pair. Nothing guest-facing is hardcoded in the renderer; its interface labels sit in one bilingual table.
- `private` (the guest list and the invitation message) is removed by the server before published content goes to the public.

## Security model

- **Admin** (`X-App-Token` = APP_TOKEN): create, list, duplicate and delete sites, and reset a site password. Deleting requires typing the site's address.
- **Couple** (`X-Site-Key`): only their own site. Keys are 32 random bytes, shown once; only the hash is stored. Comparisons run in constant time.
- **Guests**:
  - Read published content only.
  - A personal token (16 random bytes) shows only that guest's name, seats and invited functions.
  - RSVPs are validated on the server: known function, invited to it, no duplicates, 1–seats people, deadline not passed, companions capped at seats − 1, text lengths capped, edit cap.
  - Revoked tokens return 410. A token is only valid on its own site.
- **Private sites**: a password (salted SHA-256) is required for content, wishes and views. A valid personal link lets that guest in.
- **Wishes**: links refused, honeypot field, 5 per hour per sender, duplicates ignored, owner can hide.
- **Media**: type allow-list (JPEG, PNG, WebP, GIF, MP3, M4A, AAC, OGG, WAV, MP4, WebM), per-type size caps (6 / 10 / 20 MB), 300 MB per site, `nosniff`.
- **Origins**: browser calls are allowed only from `ALLOWED_ORIGIN`. Share previews (`/p/…`) and media are open, because WhatsApp fetches them.
- **Rendering**: values from content and guests are escaped or set with `textContent`. Links only accept `https://`. Media IDs must be 32 hex characters.

## API
See the header comment in `gateway/sites.js`. Summary: `/sites` (admin), `/s/<id>/…` (editor), `/w/<slug>/…` (public), `/m2/<site>/<id>` (media), `/p/<slug>[/<token>]` (share link with WhatsApp preview tags).

## Templates
Royal Elegance, Black Tie, Floral Romance, Modern Botanical, Editorial Love, Rustic Charm, African Heritage, Cinematic Love.
Each is a set of design tokens (colours, fonts, buttons, decoration, texture, opening style, envelope and seal colours, hero layout, which sections are dark) on one shared layout engine. Couples can override each token in Design. Switching templates keeps all content.

## Sections (16)
Hero, welcome, couple, love story, relationship timeline, wedding details, programme, countdown, photo gallery, video gallery, RSVP, gifts and contributions, dress code, venue and directions, guest wishes, closing.
Each section can be switched on or off, reordered (drag or ↑↓), given a layout, given a background (auto / light / alternate / dark), and duplicated where that makes sense.

## Opening experience
Background → envelope animates in → seal with initials (pulsing) → tap → seal pops, flap opens → card rises → names and date → Enter button → fade into the site.
There is also a curtain-and-monogram style and a no-opening option. Guests can skip; the opening shows once per browser session. Background music starts only after a tap, with a mute button. With reduced motion (or Animations: none), a static card with an Enter button is shown instead. Background video works on the hero (MP4 from the media library).

## Harusi app link
Settings › Wedding website: website ID + password.
- **Send guests to website** upserts each Harusi guest (ID `h-<guest id>`, name, phone, seats = party size) into the site's guest list and publishes their links.
- Every minute, and on **Get RSVPs now**, the app reads `/s/<id>/events` and updates the matching guest: Confirmed / Declined, party size, meal, notes (companions, requests, message). It also notifies on new wishes.

## Not in phase 1 (not presented as done)
- Lottie animations (CSS animation and video only).
- Automatic AI translation suggestions. The translation manager shows completion and offers "copy from the other language" for manual editing.
- OTP verification of guests.
- Custom domains. The address model is ready (one site per slug), but DNS / hosting setup is not automated.
- Email delivery of invitations. Sharing is WhatsApp, SMS, copy link and QR.
- Tenant-scoped "themes" and "pages" as separate records. A site is a single page whose theme lives in the content's `design`.

## Testing report (30 Dec 2026)

Run locally against the real worker code, with an SQLite stand-in for D1 and an in-memory KV.

- **API: 47 / 47 checks passed.**
  - Create, slug rules and taken slugs; admin-only routes.
  - Tenant isolation: one site's key cannot read another site; tokens are not valid across sites; events don't leak.
  - Draft revision conflict (409), publish, unpublish, schedule (not live early).
  - Links, revoked link (410), invited-function filter.
  - RSVP: not invited, seat limit, duplicate function, companions capped, edit flag.
  - Wishes: link filter, hiding.
  - Media: upload, type refused (415), served, usage, deleted with the site.
  - Views and stats; password lock (wrong, right, personal-link bypass); preview tags without an image when locked; key reset; delete confirmation; foreign origin refused (403).
- **Templates**: all 8 rendered in a browser through the full flow (closed envelope / curtain → opening → card → enter → full page). No script errors. Two visual defects were found and fixed: a translucent flap and a curtain panel that didn't move.
- **Editor end-to-end**:
  - Admin creates a site; site password shown once.
  - Opened the site; switched templates; uploaded 3 photos with progress; picked the hero photo from the library; edited bilingual text and venues; reordered sections; undo/redo; autosave reached "Saved".
  - Added a guest invited to one function with 2 seats; imported 3 rows from CSV (duplicate skipped).
  - Published.
  - Guest link on a phone-sized screen: personal greeting, opening, only the invited function shown, 3 people refused ("more than your seats"), 2 people + companion + diet + message accepted.
  - The couple signed in with the site ID and password, and Analytics showed the reply.
- **Harusi app**: Send guests to website → 4 guests with seats on the site. A website RSVP pulled into the app updated the guest (Confirmed, party, meal, message in notes).
- **Not yet tested**: the live Cloudflare deployment end to end (needs `APP_TOKEN` set); slow-network throttling; Safari on a real iPhone; screen-reader pass.

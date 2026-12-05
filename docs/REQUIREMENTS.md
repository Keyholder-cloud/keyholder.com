# Keyholder: next upgrades (requirements)

Agreed with the owner on 2026-11-11 ("go with your recommendations"). Built in three phases, in order.
Phase 3 waits until the owner has created the Stripe and Plaid accounts.

Status: ☐ to do · ◐ in progress · ☑ done

## Phase 1: fixes (no outside services)

### R1. Sign up first, then the questions ☑
- Order: **Sign up** (Continue with Google, or first + last name, email, password) → **the questions** →
  **"Here's what Keyholder will automate for you"** → **Go to dashboard** → the 5-step tour.
- Google is finished before any question is asked. The plan page has no Google or email boxes.
- The name question is removed (Google or the signup form gives the first and last name).
- Someone who stops halfway has an account; their next sign-in opens the questions.
- "Email me when something needs me" stays on the plan page, above Go to dashboard.
- The browser-only preview follows the same order (with its simulated Google picker and email link).

### R2. No pretend bank on the live site ☑
- Today "Connect a bank" is a simulation: it pretends to connect, adds made-up deposits every few hours and
  counts toward setup progress.
- Live site (server): "Connect a bank" says "Coming soon" until a real bank service is connected (R12).
  The browser-only preview keeps the simulation for demos.
- Setup progress counts only a real bank connection; while banks are off, that step is not listed.
- Clean-up of live accounts: remove the pretend connection, its made-up deposits and any rent those
  deposits marked as paid. Each removal is written to the account's history. Real Plaid connections (R12) and
  their transactions are never removed, even while banks are turned off.

### R3. Sign out: small icon, Settings page only ☑
- On Settings, a small Sign out icon at the top right (next to the setup circle and the Settings icon).
- No other page shows it. The big Sign out button by the Settings title is removed.

### R4. Write to us in its own popup ☑
- Help → "Write to us" closes Help and opens a separate popup: Subject, Message, Send. The confirmation
  shows in that popup.

### R5. Appearance higher in Settings ☑
- Order: Your profile → Appearance → Rent tracking → Receipts and reminders → Data.

## Phase 2: super user and team (no outside services)

### R6. Super user ☑
- The account set as `ADMIN_EMAIL` in Render becomes the **super user** (the email stays in Render, never
  in the code).
- The super user has every admin power plus R7 to R10.
- Only the super user adds, changes or removes team accounts. Two kinds:
  - **Admin**: today's admin ("Owner") powers, without the super-user extras.
  - **Support**: today's Support powers.
- Nobody can remove the super user or change the super user's powers.

### R7. Premium price ☑
- The super user sets the Plus and Pro prices (today $10 and $15 a month) in the dashboard.
- The website's Pricing page and answers update automatically.
- A new price applies to **new subscribers only**; existing subscribers keep theirs.

### R8. Promotions ☑
- Promo codes: % or $ off, for how many months, end date, maximum uses. Pause or end a code.
- Landlords enter a code when they upgrade; the dashboard shows how many times each was used.
- With Stripe on (R11), codes apply at checkout. (Phase 2 built creating, pausing and ending codes; the use count
  starts once checkout exists.)

### R9. Turn banks off ☑
- One switch turns bank connection off for everyone.
- Single banks can be turned off (e.g. one bank's connection is broken); landlords then see
  "Not available right now" for that bank.

### R10. API keys in the dashboard ☑
- "Connections" page, super user only: Google sign-in, email (Resend), address lookup (Google Places), Stripe,
  bank data (Plaid), property values (AVM). Grouped "In use" and "Coming"; the preview shows the same list.
  Each shows its status, a Test button, and lets you enter or replace keys.
- Keys are stored encrypted with `KEYS_SECRET` (a new Render setting). After saving only the last 4
  characters show. Changing a key asks for the password. Every change is logged.
- Keys set in Render keep working; a key saved in the dashboard takes over.

### R13. Address autocomplete (Google Places) ☑
- Typing a property address suggests Canadian addresses; picking one fills street, city, province, postal code
  and the map position. Through the server (the key never reaches the browser), signed-in people only, 60 a
  minute each. Plain box until the key is set on Connections. The preview suggests from sample addresses.

### R14. Overview map ☑
- Support → Overview: a map of Canada (provinces drawn in), one dot per city where landlords' rentals are,
  bigger for more landlords, with the busiest places listed. City level only, never street addresses.

### R15. Admin sees only the dashboard ☑
- No "Sample landlord app" button; admin / admin in the preview opens only the support dashboard too.

## Phase 3: payments and real bank data (needs the owner's Stripe and Plaid accounts)

### R11. Stripe payments ☐
- Upgrade to Plus or Pro by card on Stripe Checkout (Keyholder never sees card numbers).
- Monthly, flat per account. Stripe's billing page: change card, invoices, cancel.
- Promo codes (R8) apply at checkout. The dashboard's Revenue page shows real payments.

### R12. Real bank connection (Plaid), "Link bank" on Income and Expenses ☑
- Plaid (chosen over Flinks by the owner): Plaid Link for the landlord to sign in to their bank, then read-only
  transactions. Self-serve signup and a free sandbox to build and test with; major Canadian banks.
- A small "Link bank" button by the title of Income and Expenses.
- Deposits appear in Income to match to rent; withdrawals appear in Expenses to file. Read-only.
- Real time, without extra Plaid charges: Plaid keeps its own copy of each bank up to date and tells Keyholder
  (a signed webhook) as soon as it has new transactions; Keyholder reads them from Plaid's copy
  (`/transactions/sync`, included in Plaid's monthly fee per connected bank). "Check now" does the same read.
  Keyholder never asks a bank for fresh data (`/transactions/refresh`, billed per request).
- Disconnecting a bank (or deleting the account) removes the connection at Plaid too, so it stops being billed.
- A deposit that clearly is a tenant's rent is marked paid (receipt drafted); others wait to be confirmed. Bills
  from a vendor filed before are filed again the same way.
- Real bank data needs Plaid's Production access (a business review; some Canadian banks also need an OAuth
  registration that can take weeks: start early).

### R16. Property values (AVM): removed 2026-11-14 (see R22)
- An estimated market value for each property, updated monthly, from an AVM provider. Recommended: Repliers
  Estimates to start (documented API, values from an address); Teranet (Home Value Range) for lender-grade
  values; RPS also estimates rents. MLS® (CREA DDF) has no sold prices and needs a REALTOR® and a CREA
  agreement, so it is not used for values. The Connections page has the slot (provider + API key).
- Until a provider is connected, values come from the purchase price and a market index, labelled estimates.
- Built (owner, 2026-11-12: "show the Repliers estimate even before the purchase price or mortgage"):
  - Repliers' API (docs.repliers.io/reference/create-an-estimate) needs the postal code, bedrooms, bathrooms,
    square feet, and the property type and style as the MLS board writes them. The property's Value page asks
    for these once ("Get this home's value from Repliers"), with type and style picked from the board's own list.
    No purchase price or mortgage needed.
  - The value shows on the Value page and the property card: "Worth about $X, likely between $low and $high ·
    Repliers Estimates · date · usually within about N%". Where the owner lives in part of the home, the whole
    home's value and the rented share are both shown. Refreshed about once a month.
  - If Repliers cannot value a home (add-on off, a field it does not accept…), the Value page shows Repliers'
    reason and "Try again"; Support → Health logs it.
  - The server keeps each answer 30 days per home (address and details), so a home is paid for once a month;
    corrected details ask again.
  - Without a provider the figure is labelled "Rough estimate from the rent, not an appraisal" or "Estimate from
    what you paid and the local price trend" ("Sample AVM (placeholder)" is gone).
  - Connections → Property values: optional Repliers board ID (for a key that covers more than one MLS board).
    Test checks the key, lists the board's types, styles and boards, and values a sample home.

### R19. Comparison rates ☑
- "Your money is earning" compares a property's return with high-interest savings, a 5-year GIC and a broad stock
  index fund. These were fixed placeholder numbers (2.75%, 3.6%, 7.5%).
- 5-year GIC: the Bank of Canada's weekly figure for the big banks' posted 5-year GIC rate (Valet API, series
  V80691341, free, no key), read by the server each day. 2.75% for the week of Nov 4, 2026.
- High-interest savings and the stock index fund have no official rate: the super user sets them on Price &
  promotions → Comparison rates. Each rate shows its source and date in the app.

### R17. Tenants older than Keyholder: in good standing? ☑
- Adding a tenant whose lease started before this month asks: are they in good standing, and the last month
  they paid rent in full. Months up to then count as paid ("Paid before Keyholder" in the ledger).
- Tenancies added before this question existed, showing unpaid months from before the landlord started
  Keyholder, get the same question on Home and on the tenant's page, once.

### R18. Bigger Settings and Sign out ☑
- Computers: labelled buttons (icon + word, 44px tall) at the top right; Sign out on the Settings page only.
- Phones: larger icons with the word under each. The support dashboard's Sign out is a bordered button too.

### R20. Notices are official documents (Ontario) ☑
- Owner, 2026-11-12: "Update my notices to be official documents since backend is now completed."
- On the live site, Ontario's notices are the Landlord and Tenant Board's own forms, filled in by the server from
  Keyholder's records: N4 (2026/09), N1 and N2 (v. 01/04/2022), N5 (2026/09), N12 (2026/10), N11 (v. 01/04/2022).
  The files are Tribunals Ontario's (server/forms/ltb, every page identical to the published form); Keyholder fills
  only their fields. "Open the filled form (PDF)" before approving; approving signs it with the landlord's name and
  keeps exactly what was filled in, so the served form can be opened again from any notice list ("Official form").
- Served by email (the tenant agreed to notices by email): the official form is emailed to everyone on the lease as
  a PDF attachment.
- What each form needs is asked in the notice screen: N1 or N2 (units first lived in after Nov 15, 2018 use the N2),
  above-guideline reason (LTB order or application), the landlord's mailing address (N1, N2), N5 reason, first or
  second N5 and up to three dated events (and repair or replacement cost), N12 who moves in and their relation.
- Dates follow the forms: N4 7 days (+5 by mail); N5 20 days (14 for a second N5); N12 at least 60 days, on the last
  day of a rental period and not before a fixed term ends.
- Applications (L1, L9, L2) are filed online through the Tribunals Ontario Portal; the served notice is attached
  there. Other provinces: Keyholder's summary with a link to the official form.

### R21. Unit menu above the card ☑
- The "⋯" menu on a unit row on Rentals opens on top of the page (not cut off by the card), next to its button, upward
  near the bottom of the screen, and follows the button when the page scrolls.

### R22. No property estimates: worth is what you paid, or your own estimate ☑
- Owner, 2026-11-14: "remove the property valuation as it does not appear to be accurate. The user would have to enter
  the purchase price and how much is owed will be used to calculate asset value." Keep an optional "your own
  estimate" box.
- Removed: Repliers estimates (Value page, server, Connections slot; its saved key and cache are deleted), the rough
  guess from the rent, the local price trend, nearby sales, the monthly value check and estimated value growth.
- Worth = your latest own estimate or appraisal (optional, dated, removable) or else what you paid. Yours = worth ×
  your ownership − what is owed (mortgage, or your figure). Without a purchase price or an estimate: "Add what you
  paid", and the property is left out of net worth and the return until then.
- The return is rent left over plus mortgage paid down in the last 12 months, on your money in it; still compared
  with savings, a GIC and a stock index fund. Room to borrow and a rough sale figure use the same worth.
- Bank data stays with Plaid. Stripe Financial Connections offers Canadian bank data only in rollout (general
  availability planned for Q4 2026); revisit once Stripe confirms transaction history for Canadian banks.


### R23. Old estimates gone everywhere; "Keyholder was updated" ☑
- Owner, 2026-11-14: "My dashboard is still showing repliers estimate, not sure where its getting the data from."
- Estimates saved by earlier versions (Repliers, price trend, nearby sales) are removed from each account the next
  time it opens; only what the landlord entered stays (purchase price, own estimate, appraisal). The audit log notes it.
- Problems logged by the removed property values service are closed on the support dashboard's Health page.
- A tab left open keeps running the version it loaded: the server reports a fingerprint of the app it serves, and the
  app checks it every few minutes and when the tab comes back. A new version shows "Keyholder was updated. Reload to
  get the latest version." with a Reload button.

### R24. Rent status that stays put, for every kind of rental ☑ (replaces the per-person shares of 2026-11-14)
- Owner, 2026-11-20: "I no longer see paid on lara after she has paid for the month and her receipt is sent ... for
  folks that rent a unit by the room ... after I mark them as paid they go back to asking me if they have paid rent.
  Make it like it is for Lara." and "It should reflect Rent Paid - Nov 1, similar to rent due ... hover shows a question
  mark but green".
- Paid rows show a green "Rent paid · Nov 1" pill (the day it was paid) on Home and Rentals, with the same "?" help as
  "Rent due"; its explanation bubble is green.
- Cause found for rooms: rooms usually have the same rent; a bank deposit for rent already marked paid by hand was
  offered to the next unpaid room ("Rent to confirm"). Now such a deposit is attached to that payment, whichever came
  first (deposit up to a month before or two weeks after); a named sender only matches their own rent; when rooms
  have the same rent and the sender names nobody, "Whose rent is it?" lists the rooms (and rent already marked paid)
  with nothing pre-picked.
- Rooms show under their unit on Home and Rentals ("Unit Upper · by the room · 2 of 3 paid"); each room row works like
  a whole unit. A room tenant whose lease has no room number still shows. The rent roll has a row per room.
- Several people on one lease: one row and one Mark paid (the per-person rows and shares were removed). Mark paid
  fills this month first, while it is unpaid.

### R25. Security & privacy page; ready for Plaid production ☑
- Owner, 2026-11-20: a documentation page with the sections needed to comply with Plaid, in the current design, and a
  Word document with the answers Plaid asks to become a commercial user.
- Website page /welcome/security (footer "Trust" column; linked at sign-up and before Plaid opens): Plaid bank
  connections, what we collect and why, what we never do, consent and choices, retention and deletion, protections,
  incidents, service providers, tenants' information, PIPEDA rights, terms of use, reporting a security issue.
- "Connect your bank" names Plaid and links Plaid's End User Privacy Policy before "Continue to your bank".
- The Word document (kept outside the repository) answers Plaid's company and application profile, use case, the
  25-question security questionnaire with an honest status for each, and includes a starter security policy, the
  retention policy and an action list. Contact: admin@keyholder.cloud (owner, 2026-11-21).

### R26. Rooms, ending a lease, deleting a tenant ☑
- Owner, 2026-11-21: "I have 3 tenants by the room but it shows that no rooms are rented" and "Can't see the option to
  end lease or delete tenant".
- A unit rented by the room counts every room with a tenant, also before rent starts: "3 rooms rented · rent starts
  Dec 1", then "2 of 3 paid".
- End lease and Delete tenant are on each unit's or room's ⋯ menu in Rentals and at the top of the tenant's page.
  End lease: the last day; no rent after it; history kept. Delete tenant (added by mistake): removes the tenant, their
  lease(s), payments, receipts, messages and notices; with payments on record it suggests ending the lease instead.

### R27. Two-step sign-in ☑
- Owner, 2026-11-21: "Turn on two step login for keyholder as a step" (optional for landlords).
- After the password (or Google, or a new password), a 6-digit code from an authenticator app (Google Authenticator,
  Microsoft Authenticator, 1Password…), or one of ten backup codes; "Trust this browser for 30 days".
- Landlords: optional; Settings → Two-step sign-in (QR code or key, first code, backup codes; new codes; turn off with a
  code); a Start here step for new accounts and a "Turn on" card on Home (Not now hides it for 30 days).
- The Keyholder team: required before the support dashboard opens. ADMIN_RESET_TWO_STEP=true (Render, then restart)
  turns the super user's off if their phone and backup codes are lost.
- The secret is stored encrypted (KEYS_SECRET); codes cannot be reused; 5 wrong codes end the attempt; a new password
  forgets trusted browsers. Sign-ins, failures and changes are in the audit log.
- Render: render.yaml asks for the Starter web plan (always on; the free plan sleeps after 15 minutes) and the
  basic-256mb database (backups). Emails are sent from admin@keyholder.cloud.


### R28. Fingerprint or face for two-step sign-in ☑
- Owner, 2026-11-21: "enable biometrics for 2FA instead of Google 2FA only".
- Passkeys (WebAuthn, user verification required): Face ID, Touch ID, Windows Hello, Android fingerprint. Settings →
  Two-step sign-in: turn it on with fingerprint/face or an authenticator app; add more devices; remove one; add the app
  later. The first device turns two-step on and shows the backup codes.
- At sign-in the code step shows "Use fingerprint or face" when the account has a device; the code box stays as a
  fallback (app code or backup code). Turning off and new backup codes also accept fingerprint or face.
- Counts as the team's required two-step. The only remaining method cannot be removed. Turning off removes devices.

### R29. Profile changes wait for Save ☑
- Owner, 2026-11-21: "when I update profile, e.g. add phone number there is no button to save".
- Settings → Your profile: a Save button (off until something changes), "You have changes that are not saved yet.",
  then "Saved".

### R30. Units tab and Add tenant tab ☑
- Owner, 2026-11-21: "Have a separate tab for 'Add Tenant'. Tenants can be added to vacant Units. Highlight that
  landlord need a vacant unit."
- A property has "Units" (units and rooms, Add a unit) and "Add tenant" (lists the vacant units and rooms and the
  form; with none, "You need a vacant unit to add a tenant." with Add a unit). A vacant row's ⋯ has Add tenant.

### R31. Delete a unit, end a lease, archive a property ☑
- Owner, 2026-11-21: "Make it more intuitive to delete a unit, if it has not been populated, end lease for a tenant,
  and archive a property in general (eg. if it is sold)."
- Delete unit: in the unit's ⋯ menu and Edit unit, only if it never had a tenant (otherwise greyed with the reason).
- End lease: in the ⋯ menu of every rented unit or room and on the tenant's page.
- Archive property (top of the property page): Sold or No longer rented, a date; running leases end that day; it leaves
  Home, Rentals and totals; records stay and taxes count it up to that date; Restore from the bottom of Rentals.

### R32. Bronze: one clear two-step path ☑
- Owner, 2026-11-21: "multiple paragraphs asking to Add what I paid ... make the progression more clear ... grey out
  the next".
- One "Two steps to see your full picture" box: 1 Add what you paid, 2 Add your mortgage ("Do step 1 first" until
  done). The duplicate buttons are gone; "Use your own estimate instead" stays as a small link.

### R33. Start fresh with real bank data ☑
- Owner, 2026-11-21: "I have added live Plaid keys, reset expense data for all and get us started on using real
  bank data" (confirmed: bank-matched rent payments go too).
- Support → Banks (super user, live site): "Start fresh with real bank data" needs the password and START FRESH.
  For every landlord it removes every expense, bank transaction and bank connection (also at Plaid), the remembered
  "not rent", personal and category choices, and rent marked paid from a bank deposit with its receipts. Properties,
  tenants, leases, rent marked paid by hand, notices and messages stay. In the audit log.

### R34. Remember this device (two-step) ☑
- Owner, 2026-11-21: "give the option to remember MFA on this device once it is completed for the first time";
  "user can use either if both are registered".
- After the second step (fingerprint/face, app code or backup code): "Remember this device?" Yes / Not now. A
  remembered browser skips the second step; each use keeps it 30 more days; a new password forgets them all.
- Settings → Preferences → Two-step sign-in lists remembered devices (this device marked) with Forget / Forget all.
- With both fingerprint/face and an app, sign-in offers both on one screen.

### R35. Bank transactions: money in is rent or not; money out is an expense ☑
- Owner, 2026-11-21: "Only income are rent, debits have to be expenses. So if its an income and its not rent then
  remember and remove"; "remember category regardless of where it is categorized".
- Money in: matched to rent (Home and Rentals, "From your bank"), or "Not rent": set aside and the sender is
  remembered (a tenant's name is always asked about). With no rent owed, Home's card is "Not rent" in one tap.
- Money out: Expenses → "From your banks": property and type; the vendor's property and type are remembered whether
  filed there, from the expense form, or edited later; "Personal" sets it aside and remembers the vendor.
- "Rent found in your banks" is no longer in Settings.

### R36. Settings → Preferences ☑
- Owner, 2026-11-21: "Appearance, two step signin, rent tracking ... should be all in one pill called Preferences".
- One card with a short row each showing what it is set to; tapping opens it there (links like /settings#two-step
  open that row).

### R37. Add tenant next to List unit; Plaid OAuth and errors ☑
- Owner, 2026-11-21: "also have a quick button for Add Tenant by the side"; "Why did plaid not connect to my RBC?".
- Vacant units and rooms: Add tenant next to List unit (Home) and Find a tenant (Rentals).
- Link tokens carry redirect_uri APP_URL/plaid-oauth (OAuth banks: RBC, TD, Scotiabank…); register it in the Plaid
  Dashboard (API → Allowed redirect URIs). If it is not registered, Link opens without it and Health says so.
- When Plaid's window closes with an error, its code, type, request id and session id go to Platform → System
  health and the audit log; the landlord sees the code.

### R38. Tenants (property tab and page), floating ⋯ menus, Preferences on one line ☑
- Owner, 2026-11-21: "Make the tab - Tenant ... show the list of tenants and give options to work on them, give the
  Add tenant option, and find a tenant buttons ... to the side"; "do it on both"; "the 3 dots makes a drop down that is
  not visible"; Preferences "one line ... utilize icons ... keep the content as like one line".
- Property page: "Tenants" tab (replaces "Add tenant"): every tenant with unit/room, rent, status and ⋯ (Raise rent,
  End lease, Delete tenant); at the side the counts, Add tenant (the form opens above the list; off with "You need a
  vacant unit" + Add a unit when none) and Find a tenant. /add-tenant?unit= opens the form for that unit.
- Tenants page in the menu (phones: More): the same for every property, with the property on each row; Find a tenant
  lists the properties with a vacancy.
- Every ⋯ menu floats above the page (Home, Rentals, Setup progress), opening upward near the bottom.
- Settings → Preferences: one line each with an icon: Appearance (Device / Paper / Night, Grain), Two-step sign-in
  (On, Face/finger, App, Backup · n, Remembered · n, turn off; each opens its panel), Rent tracking (I mark it / My
  bank, a chip per bank with ×, Check now, Add bank).

### R39. Remember device (fixed), shorter sign-in, real application form, Find a tenant page, compact Settings ☑
- Owner, 2026-11-21: "2FA does not remember for my computer"; "too much text on the login page"; "the link to apply
  for a unit is broken ... showing keyholder.ca"; "Check through to make sure all the links are valid"; "Find a tenant
  should ... be its own page"; "Place preferences above my profile, and make profile more compact"; "add tenants when
  renting by the room on home page"; "The empty margin on the pages ... divide by 3".
- Remembered device: a site-wide cookie `kh_device` (path /; the old `kh_trust` is still read and then cleared);
  every sign-in logs whether the browser said it was remembered and whether it was found (no token in the log).
- Two-step screen: "Confirm it's you", the fingerprint button, "App or backup code", Continue, Back. "Remember this
  device?" with Remember / Not now side by side.
- The application link is this site's address: APP_URL/apply/<listing>. The page needs no account; it shows the
  address, unit, rent and date, and asks only fair questions (people, income, current home, tenancy, references,
  consent). Sending adds the application to that unit and emails the landlord. Pages at deeper addresses load the app
  from the root (`<base href="/">`).
- Find a tenant is its own page: /rent/property/<id>/find (back to that property's Tenants) and /find (every vacancy).
- Settings: Preferences first; the profile is three fields a row with the email choice next to Save.
- Home: a unit rented by the room with free rooms has Add tenant on its row. Page top space ÷ 3.
- Links: every internal link on the website and app opens a real page (checked by a crawler); other addresses use
  keyholder.cloud.
- Rent tracking: switching to "I mark it" with banks connected opens a confirmation (20% larger) naming the banks it disconnects; Keep my bank / Disconnect and mark it myself.

### R40. Support replies reach the customer's email ☑
- Owner, 2026-11-21: "when support sends a reply, the customer does not receive it. It should go to their email."
- Cause: the live site has no email provider switched on, and emails were marked done ("logged") without sending.
- Now on the live site, with email off, every email stays queued (replies, receipts, reminders) and is sent once
  email is switched on (Support → Connections → Email); emails older than 7 days by then are not sent late. The log
  says how many are waiting. Replying in the support inbox shows "Email is off ... sent once email is switched on".
- Settings: Receipts and reminders and Data on one line each like Preferences; profile compact; "I mark it" asks
  before disconnecting banks.
- Owner, 2026-11-21: "Remember this device should be a check box not a new page during login": a "Remember this
  device" checkbox on the second-step screen (applies to the code and to fingerprint/face).
- Owner, 2026-11-21: "The margin/space above all the pages too big, cut down to 1/3": on computers Setup and
  Settings sit at the top right beside the page title, and pages start 35px from the top (owner: "too high up ... maybe 35px down").

### R41. No market rent or rent-increase suggestions ☑
- Owner, 2026-11-22: "How do you check for market rent and how do you recommend rent increases, please remove that
  feature." (It compared rent with a fixed placeholder table per city and bedrooms, and suggested the earliest legal
  date and the guideline cap.)
- Removed: "$… below market · raise from … up to …" on Rentals/Tenants, "Rent compared with the area" on the
  property, and "Rent increase possible" in Home's Coming up. Raise rent stays in each tenant's ⋯ menu (N1 etc.);
  the owner chooses the amount. Pages start 35px from the top on computers.

### R42. Old data cannot come back; turned-off banks greyed; Overview top row half height ☑
- Owner, 2026-11-22: "My bank data went back to old data why is that? fix it". Cause: a device still holding its
  copy from before Start fresh saved it later; its starting version was older than the 50 kept, so the merge put
  everything removed back. Now: Start fresh gives the data a new epoch and the server refuses copies with an older
  one (the device gets the current copy); a save from a version no longer kept keeps the server's copy; 200
  versions are kept. A one-time repair at start-up removes what came back (expenses and bank-matched rent from
  before the reset, transactions of banks no longer connected) and keeps everything added since.
- Owner: "when a bank is turned off from admin, it should be greyed out": greyed in Rent tracking ("Turned off by
  Keyholder") and in Support → Banks.
- Owner: "Needs you and where your landlords are is too long, half the height": 378px; the map sits beside its city
  list; the list scrolls.

### R43. Upload bank statements, any format ☑
- Owner, 2026-11-22: landlords upload statements for banks Keyholder cannot connect to or months before they
  connected. PDF (text, or scans read on the device), photos, CSV/TSV, Excel (.xlsx), OFX/QFX/QBO and QIF.
  Dates, signs and columns are worked out per file; the running balance and the opening/closing balances are
  checked ("Adds up", "Does not add up", or nothing to check). Every line is shown to tick before it is added.
  A second upload of the same lines, or a line already from a connected bank (same amount within 3 days), is skipped.
- Money in is matched to rent; rent already marked paid is linked to the line, never paid twice. Rent can always
  be marked paid by hand (tenants get their receipt). Money out waits under From your banks, filed by the
  vendor's remembered choice. "Upload statement" sits beside Check bank and Add an expense.

### R44. Records from, tax years and missing information ☑
- Each property has a records-from date (default January 1). Expenses opens with a grid of tax years; the
  current one (last year until April 30) is active and shows its total and what is missing.
- Missing information per month: bank statement, rent not marked paid, mortgage payment; per year: property
  tax and insurance. Each can be ignored.

### R45. Close the year (Paperwork → Taxes only) ☑
- Steps: records from, statements (missing months listed, upload), rent, mortgage, property tax and insurance.
  When the year has no gaps left, it offers the year before. From defaults to January 1 on Taxes and Expenses.

### R46. Staged progress score ☑
- Four stages of 25: Set up, Rent running, Know your numbers, Tax-ready. A later stage counts only once the
  earlier ones are done, so an empty account starts near zero. The ring colour moves rose → amber → blue → teal
  → green at 100.

### R47. Regular costs and expenses ☑
- Regular costs add Legal fees, Management or admin fees and Other. A suggestion stays until it is added or
  ignored (×), per property and year. Add an expense opens the form; the camera is a button in it.

### R48. Banks page removed from Support ☑
- Plaid cannot hide banks in its own list, so turning banks off is gone, with the Banks page. Start fresh moved
  to Support → Connections.

### R49. Go-live audit: one story, tidy code, clean database ☑
- Owner, 2026-11-22: audit UX/CRO/usability everywhere, refactor, make the story and plans consistent, optimise
  the database and clear it for launch.
- One offer everywhere (website, signup, FAQ, support dashboard, server): Starter is free for good for one
  unit; Landlord is the set price per unit a month from 2 units; every feature is in both plans; no trial; no
  card until card payments open, and never a charge without agreeing first. Removed claims the app did not
  back up: "Data kept in Canada" (Render stores data in the US, as Security & privacy says; now "Canadian
  privacy law (PIPEDA)"), Silver/Gold and several banks as paid-only, and "early access … not final".
  The support dashboard's revenue uses the price the super user set, not a fixed $8; trial buttons are gone.
- Usability: on phones a row with two buttons puts them on their own line (they covered the status and cut
  names to "U…"); names wrap to two lines. Expenses shows a quiet camera mark instead of "no photo" on two
  lines. The website tour's app screens were retaken (they showed the old Home).
- Code: unused components and helpers removed (about 25), and their imports.
- Database (migration 010): trial date dropped, the turned-off-banks setting removed, indexes for tickets,
  emails and expiry clean-up; the daily clean-up also removes expired two-step steps and remembered devices.
- No automatic clear-out of accounts (owner chose to ship without it).

### R50. Face ID per device, authenticator on a phone, confirm before clearing ☑
- Owner, 2026-11-22: "On mobile the faceid does not work … I cannot scan my phone with my phone." Cause: Face ID
  had been added on one device only; a passkey works on the device that added it.
- After signing in with a code on a phone or computer that can use fingerprint or face, a one-line offer:
  "Skip the code next time?" → Set it up (or Not now, remembered on that device).
- "Confirm it's you" before adding or removing fingerprint/face and before Clear all data: signing in counts
  for 10 minutes; after that the landlord's usual way first (password, or Google again for Google accounts),
  or fingerprint/face, or an app code. The server enforces it (sessions.verified_at, migration 011) and logs it.
  Clear all data now runs on the server (new epoch, so an open copy elsewhere cannot bring data back).
- Authenticator app on a phone: no QR code; "Open in my authenticator app" (otpauth link) and the key with
  Copy key. Computers keep the QR code, with the key and the link under it.
- Follow-up (owner, 9:16 a.m.): on the phone, "Use fingerprint or face" opened the QR code for borrowing another
  device's passkey. Now Face ID leads at sign-in only on a device where it was added or used; elsewhere the code
  leads with a note ("set up on another device … Try it anyway"), then the app offers Face ID for that device.

### R51. Email code, Face ID straight from the tap, email → Face ID sign-in ☑
- Owner: "Email me a code works" — on the second step, "No app? Email me a code": 6 digits to the account
  email, once, 10 minutes, 3 per sign-in (migration 012).
- Owner: Face ID on the phone never finished being added: Safari opens Face ID only straight after a tap, and
  the app fetched from the server first. Now everything is fetched before the tap; after "Confirm it's you"
  the button says "Now tap to scan Face ID".
- Owner: "Once it is setup, confirm is you should only be scanning your fingerprint or your faceID once you
  enter the email." On a device with Face ID, the sign-in page fills in the email and shows "Sign in with Face
  ID" (no password, no code; "Use my password instead" is a link). The second step there shows only "Use Face
  ID" ("Use a code instead" is a link). Words follow the device: Face ID, Touch ID, fingerprint, Windows Hello.
- Owner: "Remove try it anyway" — removed; elsewhere: "Enter a code once on this device; then you can use Face ID here."

### R52. Faster checks; Home: compact all-in, year to date, rooms folded; Touch ID on older devices ☑
- Owner: "Why are fixes now taking so long … make testing modular". `node scripts/affected.mjs` prints only
  the checks the changed files need; GitHub runs everything in parallel parts (unit/build, real-server
  end-to-end, and the page checks in 4 parts) instead of one long job.
- Home: "All rent is in" has a small house icon on the same line (no big picture); the bank line hides when
  all rent is in; Check now is for the Landlord (paid) plan only (Home and Settings). A "2026 so far" card
  (properties, units rented, worth; rent in, costs, kept; See the full picture) sits above last month's review.
  Units rented by the room fold their rooms under one line, closed at first, with an arrow to open.
- Touch ID on a laptop set up before devices were tracked: the server tells which kinds of device have it
  (Mac, iPhone…), so that kind of device leads with Touch ID / Face ID. The second step's links are tidy
  ("Email me a code", a quiet Back); the note is one line: "One code here, then Touch ID next time."

### R53. Settings in tabs with Billing; net worth on Home; "You kept" colour ☑
- Settings: Profile (with two-step sign-in) · Preferences · Reminders · Data · Billing, each at /settings/<tab>;
  old links (/settings#two-step) open the right tab; rows roomier. Billing: the plan (Starter free for good /
  Landlord per unit), units and properties, what is included, and payment (no card until card payments open).
- "2026 so far": Net worth first, with "Worth … · Owed …" under it.
- "You kept" is green when positive, light red when negative.

### R54. PDF receipts, Resend receipt, 8-line lists, two-step in Preferences, setup "Do it" closes ☑
- Every receipt email carries a formatted one-page PDF (landlord, tenant, rental, month, amount, date and way
  paid, receipt number, balance, signature, PAID stamp). A resend is the same receipt, sent again.
- Resend receipt: Income (each paid row), Paperwork → Letters, the tenant's ledger and Messages sent, and the ⋯
  menu of a paid row on Home (Automatic sending stays immediate). A draft receipt is sent instead.
- Ledgers, payments, messages, notices, mortgage payments and the support audit log show 8 lines, then Show more.
- Two-step sign-in sits in Settings → Preferences.
- Setup progress: "Do it" goes to the page and the popup closes ("What you paid" opens its form there).

### R55. Free for most use; paid for banks and 3+ properties; cash flow numbers match ☑ (plans replaced by R-Plans below)
- Starter (free, for good): up to 2 properties and everything day to day — rent, PDF receipts, reminders,
  expenses, statement uploads, notices and forms, applications, year-end and taxes. Landlord (paid): connecting
  banks (with Check now) and more than 2 properties. On Starter those buttons are greyed with a lock and open
  "Part of the Landlord plan" with Upgrade (a request to the team until card payments open). The server refuses
  a new bank connection on Starter. Existing properties and banks keep working.
- Wording everywhere: for all landlords (no "1 to 10 units"); free for most use, pay for advanced features.
- Home's "Money out" is the Cash flow page's (costs, improvements and mortgage payments), so Rent in − Money out
  = You kept on both.
- A resent receipt is the same receipt (no "Copy" wording).

### R56. Landing page: understood in 5 seconds ☑
- Hero: "Keep every expense. Get back what you're owed at tax time." / "The rental toolkit for landlords:
  expenses, rent receipts, tenant applications, notices and your year-end taxes in one place." Get started + How
  it works; "Connect your bank or upload a statement · No credit card required"; a dashboard picture (sample
  profit, expenses caught, an application to review) instead of a house photo.
- The five jobs in one row (Track expenses, Send receipts, Screen tenants, Write notices, File taxes); each opens
  its tab in the feature explorer: Expenses (the small-leaks problem, statement → sorted expenses), Year-end and
  tax (profit, net worth, T776 lines for review), Applications, Letters and forms (late → letter), Receipts.
- How it works (connect or upload, review, send and file), the real-screens tour, who it is for (every landlord),
  questions. Footer: Keyholder is not a law firm or a tax advisor. Same colours and fonts.
- [CONFIRM] provinces and forms beyond Ontario's LTB forms before claiming them on the page.
- Owner: headline changed to "Manage your rental property without the paperwork." (managing first); the subhead
  names the jobs: track every expense, send rent receipts, screen tenants, write notices, get taxes ready.
- Setup progress ring: one colour from red (0) through amber to green (100), ring and inner circle alike (dark mode too).
- Owner: the progress ring's bar stays the brand indigo; only the inner circle goes from red to green.
- Phones: the Income table and a tenant's rent history become stacked cards, so the receipt number and
  Send/Resend are on screen (they were off the right edge of a wide table).
- Owner (Nov 22): headline "Manage your rental property with ease."; the subhead says Keyholder takes away the manual
  effort. Home's year summary drops the "Worth · Owed" line. Income → Mark rent paid goes step by step: who paid,
  which month (each month shows what is due or paid), amount and date, then a done step with the receipt and a
  Send receipt (or Resend) button right there.
- Owner (Nov 22, batch 2): website hero is the headline alone, with a 3-picture slider (profit and expenses, rent in
  and receipts, portfolio). Features and Contact are pages of their own (Overview is shorter). Contact form on the
  website (signed out, /api/contact) and on the app's Help page (answers left, form at the side). Link previews
  (WhatsApp etc.) show og.jpg. Billing shows the two plan cards; Upgrade asks, Cancel switches to Starter at once.
  Setup ring: plain inner circle. Home 2026 so far: each number in a box. Income list: no How or receipt number
  (View + Send/Resend). Expenses: year buttons without totals; regular costs as same-size boxes, 8 then Show more.
  Leases: end date only, next increase as date ↑ %. Prepare: compact summary; only failing checks are listed.
- Owner (Nov 22): every email also goes out as a designed HTML version (card, buttons for links, a details table for
  receipts, a big sign-in code); tenant emails lead with the landlord's name; Keyholder is only a tiny logo and line
  at the bottom. The plain text stays as the fallback.
- Owner (Nov 23): Settings has 3 tabs (Profile, Preferences with Reminders and Data, Billing). A receipt's View in the
  app is the same as what the tenant gets: the PDF's layout and details (one shared source), with Download PDF.
- Owner (Nov 23): website header A (floating frosted pill, menu in a segmented pill, gradient Sign up). In night mode
  (Keyholder set to Night, or the computer in dark mode) the website is dark with header B (navy bar, white logo,
  gradient underline, white Sign up); pictures of the app stay light.
- Owner (Nov 23): Mark paid from Home, Rentals or a tenant's page opens on the month due (with Other month), then
  shows the receipt with Send receipt. A receipt to send comes before other steps for that tenant; a unit rented by the
  room says "N receipts to send" while its rooms are folded. On phones the status and its button share one line.
- Owner (Nov 23): a room (or unit) whose rent starts next month and is paid ahead shows Rent paid everywhere (Home,
  Rentals, Tenants, the unit's "N of N paid", the tenant's ledger with its receipt).
- Owner (Nov 23): a paid month shows "Receipt to send" (with Send receipt) until its receipt goes out, then "Rent paid"
  (Home, Rentals, Tenants, rooms and whole units alike).
- Owner (Nov 23): Income → Add other income (bill share, parking, laundry, storage, late fee, other). A bill share picks
  the bill and splits it between the tenants; from a tenant it makes a numbered PAYMENT RECEIPT (same PDF design) to
  send. Bank deposits that match no rent offer "Bill share or other" first (sender remembered); "Not rental income"
  stays. Other income counts as money in and as T776 line 8230. Improvements are kept out of Money out and You kept
  (one line under the summary); Taxes has Capital improvements: class picker, spreadsheet download, and three ways to
  file (claim CCA, cost base only, send to accountant), as options to discuss, not advice. You kept: same box as the
  others, only the number red or green.
- Owner (Nov 25): Settings → Sending: the note matches the choice (Automatic vs I approve each one). Tenants have a
  first and a last name (Add tenant and Edit contact), both required, like landlords at signup. Every email to a tenant
  (receipts, reminders, messages, notices) copies the landlord (cc), once per email batch for a shared lease.
- Owner (Nov 25): mortgage payments count in Money out (Home summary, Cash flow) only from the month a property's
  records start (its "records from" date, else its first recorded rent or cost); nothing recorded yet: none. Taxes still
  uses the full year's mortgage interest.

### R-Plans. Free for your first 2 units; Plus and Pro (Dec 5, 2026) ☑
- Free (stored as `starter`): 1 property, up to 2 units, everything day to day; no bank connection (upload statements).
- Plus (`plus`): $10 a month (CAD) for the account, up to 10 units in any number of properties; no bank connection.
- Pro (`landlord`, the stored id is unchanged so no account is moved): $15 a month, any number of units, bank
  connection with Check now. The super user sets both prices; a new price applies to new subscribers only.
- Free accounts made before the change keep the old free limit (2 properties, any number of units). The date of the
  change is saved once by migration 021; no account row is changed.
- Add property, Add unit and spreadsheet import stop at the plan's limit and open "Part of Plus/Pro" with Upgrade.
  The server refuses a new bank connection unless the plan is Pro.
- Wording everywhere (website, signup, link preview, reels): "Free for your first 2 units". Prices are shown on the
  website's Pricing page and in the app, never in the reels or the homepage video.


# BESA driver system

Office: `/office/`. Drivers: `/portal/`.

## One office, one menu

`operations/shell.mjs` draws the only menu and `operations/shell.css` sets the only look. Add a page by adding a line to `MENU`; never give a page its own header or tabs.

| Menu | Pages |
|---|---|
| Home | What needs doing across drivers, pay and fleet |
| Drivers | Drivers, Checklist, Agreements, Training, Performance |
| Rota | Today, Rota |
| Fleet | Van status, Vehicles, Van checks, Damage, Due dates, Incidents, Equipment |
| Pay | Invoices, Build pay, Deductions, Money (and Van costs) |
| Messages | Questions, Announcements, Driver help |
| Reports | Reports, Activity log |
| Settings | Company, rates, office users, password |

Removed on 25 December 2026, because each repeated another page: the second Overview, the old Drivers & Onboarding area, Payments (work summary), Payment Tracker (the Google Sheet is the one in use) and the first registration form. Nothing was saved in them on the server except two empty driver checklists, which the Checklist page still uses. Old addresses redirect.

## Daily running

Tables and rules: `20261225230000_dsp_operations.sql`. Entry points: `besa_dsp` (office) and `besa_driver_dsp` (drivers).

- **Rota** (`platform/rota.js`, rules in `rota.mjs`): one shift per driver per day, saved on each tap and logged. Drivers see only published weeks and answer yes or no. A change of shift clears their answer.
- **Today**: vans. A van goes out once a day and only if it is Active, has no open repair, is not marked uninsured and its MOT has not ended. "Give out vans" keeps each driver's usual van.
- **Damage**: a morning report goes to whoever had the van last before that day. A charge creates an approved deduction with the photo and the driver's explanation.
- **Build pay**: worked days, trainee days, extras, lead pay and deductions, through the same calculation as the Amazon file. Trainee days are held until Amazon shows the ridealong once its file is loaded.
- **Load from Google Sheets** (Rota page): pastes of the driver list, ROTA tab and Van Allocation tab. Always previewed. The sheets are never changed.
- **Attendance**: Here, Late, No show or Cancelled on the day board. A no-show or a cancellation gives the van back and no longer counts, so the page shows the gap and who is on standby.
- **Stops**: a driver whose right to work or licence has ended, or whose onboarding is not finished, cannot be given a shift or a van. An owner can allow one day with a reason, which is kept. More than six days in a row, across weeks, is shown on the rota and needs a reason to publish.
- **Changes after publishing**: the driver sees a card until they confirm it, and the rota lists who has not seen theirs with a WhatsApp link.
- **Start times**: the usual times, report place and office phone are in Settings; one day can differ (day board, Start times and note).
- **Van history**: when a van comes off the road during the day, `besa_van_use` keeps who had it, so damage goes to the right person. Vans can be swapped in one step, and a past day (21 days) can be corrected with a reason.
- **Amazon files** (`platform/amazon.mjs`, read in the browser): the weekly invoice PDF on Money, compared with the rota day by day, and the van payment Excel on Van costs, matched by VIN or registration. Loading the same file twice adds nothing.
- **Van photos** are removed after 30 days, unless they are proof for a damage report. This runs when an office page is open.
- **Coaching notes** are written on Performance or the driver page, and the driver confirms they have read them.
- **Plan ahead**: 13 weeks of route targets against active drivers.
- **Week numbers** follow Amazon: weeks start on Sunday, week 53 of 2026 is followed by week 1.
- **Current drivers** (`existing`) skip the application questions; they still confirm details, bank, tax and documents and sign the agreements.
- The built-in van photo check is used only when the van check link in Settings is empty. Before switching, add the 30-day photo clean-up.

## What SAM has and where it is here

| SAM | Here |
|---|---|
| Driver lists, onboarding progress | Drivers |
| Personal, operational, training, next of kin | Driver page, left side |
| RTW, DVLA, KYC selfie, points, check code | Driver page; the driver sends, the office approves with a method, evidence and expiry |
| Bank, NI, UTR, VAT, unlock | Bank and tax; masked, unlocking is logged, new bank details need a phone check |
| Toxicology, background, induction, additional documents | Driver page |
| Agreements, signed/unsigned, PDF | Agreements; versioned, the signature covers the exact file |
| Invoices: income, deductions, VAT, gross, paid, balance | Payments: Draft, Approved, Published, Part paid, Paid, Void |
| Deductions with instalments, evidence, comments | Deductions; weekly limit, driver sees reason and photo |
| Activity log, notes, offboarding | Driver page |

| Incidents | Incidents; drivers report with photos, the office can create a deduction |
| Safety training | Training; the database marks the answers |
| Announcements, devices | Announcements, Equipment |
| Rate cards, admin fee | Settings, Rates; dated, past weeks never change |
| Users and roles | Settings, Office users (Owner, Payroll, Onboarding, Operations). They cover these screens |

| Dashboard cards | Home; press a line to see those drivers |
| Add New Driver, training date, invite | Drivers, Add new driver |
| Add New Invoice, rate cards | Pay, Invoices, New invoice; Settings, Pay items |
| Performance | Performance; load the Amazon weekly CSV |
| FAQ | Driver help |

Not built: automatic DVLA or right-to-work checks, importing drivers from SAM, moving money. Van checks stay in the existing van check app; drivers get a link.

Test drivers: "Add test driver" on the Drivers page. They are marked TEST, use TEST- document numbers and are always left out of the bank file. Until an email sender (SMTP) is set up in Supabase, use "Get sign-in code" on the test driver's page. Codes cannot be shown for real drivers.

Different on purpose: no VAT pot (VAT is paid to the driver), pay shown at £137.70 a route without a van rental line. The £15 weekly admin fee is kept, and like SAM it is taken after the minimum wage check. A non-VAT driver gets an invoice with no VAT. A VAT-registered driver gets a self-billed VAT invoice, only with a current signed self-billing agreement and a verified VAT number.

## Inviting a driver

Drivers, Add new driver (or Invite link on an existing one). The office gets a private link to send on WhatsApp. It lasts 7 days, works once (with a ten minute retry), and a new link stops the old one. Only a hash is stored. The function `besa-driver-invite` swaps it for a sign-in, so no email sender is needed. The driver then completes 10 saved steps: details with 7 years of addresses, background check details, next of kin, passport and right to work, licence, bank, tax, experience and van, declarations, send.

Like SAM there are two parts. Part 1: the driver sends their details, licence and right to work, the office checks them and presses Approve details. Part 2: the driver gets a link to sign the agreements, then the office presses Confirm onboarded. Nobody can sign before approval, and nobody is active before the documents are signed and every check is approved.

Unspent convictions are kept in their own column of `besa_driver_applications`. The office page never loads them until someone with the Owner or Onboarding role presses Open convictions answer, and every opening is recorded. The form tells applicants their details are kept for 3 years. Nothing is deleted automatically.

The older `/onboarding/` form no longer issues links. What it stored is kept.

## Signing

Drivers read each published agreement on the page and tap Sign here once. Their name, a signature made from it, the time and the exact file (SHA-256) are kept, and the next document opens. A signed copy is the published file with a signature page added, made when it is opened. Agreements can be added as PDFs or one ZIP, then published together. The agreement files themselves are kept out of this repository.

## Weekly invoices

Invoices, Load pay sheet. Paste the finished week from Google Sheets, or choose the Excel file and week. Each row must add up to Invoice pay, the start date must be a Sunday, and a sheet still marked DRAFT is refused. Drivers are matched by Pay name. The NI column is never read or sent. The database adds the admin fee and VAT, checks the minimum wage and creates everything or nothing. Van damage and route deductions use an open entry in the deductions register, or are added to it. Then: Approve, Publish and tell drivers, Download bank file, Mark as paid.

`besa-notify` emails each driver once, with a private link that opens their invoices (7 days, works once). It needs the function secrets `MAIL_USER` and `MAIL_PASSWORD` (for Google Workspace, an app password) and optionally `MAIL_HOST`. Until they are set, use the WhatsApp message for the group or Send link to driver on one invoice.

## Go-live order

1. Make the GitHub repository private before real drivers are added. Until then encrypted backups can be downloaded by other GitHub users.
2. Take a backup and confirm it restores.
3. Drivers become signed-in users for the first time. Check that no live rule trusts every signed-in user. This must return only rules that call an administrator check or belong to this migration:
   `select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies order by 1,2,3;`
   Also check signed-in users cannot run functions they should not:
   `select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute');`
   Checked on the live database on 25 December 2026: every rule needs an administrator.
4. Apply `20261225103000_document_log_mfa_payroll_drafts.sql`, `20261225120000_driver_platform.sql` and `20261225130000_driver_operations.sql` , `20261225140000_driver_extras.sql`, `20261225160000_driver_invites.sql`, `20261225180000_application_questions.sql`, `20261225200000_two_part_onboarding.sql` and `20261225210000_pay_sheet_invoices.sql`, `20261225230000_dsp_operations.sql` and `20261226120000_amazon_files.sql`.
5. Deploy the functions `besa-candidate-intake`, `besa-driver-account`, `besa-driver-invite` and `besa-notify`.
6. In Supabase: turn off public sign-ups, add `https://besalogistics.co.uk/portal/` as a redirect address, set up an email sender (SMTP), and put `{{ .Token }}` in the sign-in email so it contains the code.
7. Deploy the website. In Settings, check the company details.
8. Upload BESA's own approved agreements, including the self-billing agreement.
9. Try it with two or three drivers, then run at least two weeks beside SAM and compare every figure before relying on it.

## Tests

`tests/database/platform.test.mjs` and `tests/platform.browser.spec.cjs` need `BESA_TEST_DB`, a blank Postgres prepared with `tests/database/prepare.sh`. Never point it at the live database.

## Practice copy

`/practice/` is the same office and driver pages with a database of made-up people inside the browser tab (PGlite). `practice/inside.js` runs first on each page, sends every database request to `practice/server.mjs` and gives the page its own storage, so the live database and real sign-ins are never touched. Everything is cleared when the tab closes. The database files come from `tests/database/stub.sql` and the same migrations, so a new migration must be added to `tests/database/prepare.sh`.

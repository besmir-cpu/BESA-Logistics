# BESA driver system

Office: `/office/records.html` and `/office/payroll.html`. Drivers: `/portal/`. Nothing here is live until the steps below are done.

## What SAM has and where it is here

| SAM | Here |
|---|---|
| Driver lists, onboarding progress | Driver Records, Drivers |
| Personal, operational, training, next of kin | Driver page, left side |
| RTW, DVLA, KYC selfie, points, check code | Driver page; the driver sends, the office approves with a method, evidence and expiry |
| Bank, NI, UTR, VAT, unlock | Bank and tax; masked, unlocking is logged, new bank details need a phone check |
| Toxicology, background, induction, additional documents | Driver page |
| Agreements, signed/unsigned, PDF | Agreements; versioned, the signature covers the exact file |
| Invoices: income, deductions, VAT, gross, paid, balance | Payments: Draft, Approved, Published, Part paid, Paid, Void |
| Deductions with instalments, evidence, comments | Deductions; weekly limit, driver sees reason and photo |
| Activity log, notes, offboarding | Driver page |

Not built: incidents, safety training, announcements, devices, a link to van checks, performance scores, automatic DVLA or right-to-work checks, importing drivers from SAM, moving money, user roles (every administrator has full access), editable rate cards (rates are in `payroll/engine.mjs`).

Different on purpose: no £15 admin fee, no VAT pot (VAT is paid to the driver), pay shown at £137.70 a route without a van rental line. A non-VAT driver gets a payment statement. A VAT-registered driver gets a self-billed VAT invoice, only with a current signed self-billing agreement and a verified VAT number.

## Go-live order

1. Make the GitHub repository private.
2. Take a backup and confirm it restores.
3. Drivers become signed-in users for the first time. Check that no live rule trusts every signed-in user. This must return only rules that call an administrator check or belong to this migration:
   `select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies order by 1,2,3;`
   Also check signed-in users cannot run functions they should not:
   `select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute');`
   The rules for `besa_drivers` and `besa_vehicles` were made outside this repository, so they have not been checked.
4. Apply `20261225103000_document_log_mfa_payroll_drafts.sql`, then `20261225120000_driver_platform.sql`, on a test project first.
5. Deploy the functions `besa-candidate-intake` and `besa-driver-account`.
6. In Supabase: turn off public sign-ups, add `https://besalogistics.co.uk/portal/` as a redirect address, set up an email sender (SMTP), and put `{{ .Token }}` in the sign-in email so it contains the code.
7. Deploy the website. In Settings, check the company details.
8. Upload BESA's own approved agreements, including the self-billing agreement.
9. Try it with two or three drivers, then run at least two weeks beside SAM and compare every figure before relying on it.

## Tests

`tests/database/platform.test.mjs` and `tests/platform.browser.spec.cjs` need `BESA_TEST_DB`, a blank Postgres prepared with `tests/database/prepare.sh`. Never point it at the live database.

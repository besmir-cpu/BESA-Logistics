# Release: security fixes and Weekly Pay

Nothing here is live until the owner approves each step. Keep this order.

1. **Make the GitHub repository private.** Old GitHub Pages bookmarks may stop working; the company site is unaffected. Confirm Netlify still has access and check the account's private Actions minutes and storage.
2. **Run the `foundations` checks** on the branch.
3. **Apply** `supabase/migrations/20261225103000_document_log_mfa_payroll_drafts.sql`. It enforces two-step sign-in, adds the document viewing log and allows payroll drafts.
4. **Deploy** the `besa-candidate-intake` Edge Function. It must follow step 3: without the log table it refuses to open documents.
5. **Merge to main.** Netlify publishes the office.
6. **Check:** sign in with two-step, open one test document, save and reload one Weekly Pay draft, then run the backup workflow by hand.

Rollback: restore the previous Netlify deploy and Edge Function. Leave the database additions in place.

## Weekly Pay rules
- One paid day per driver per date with deliveries. £137.70, or £140.40 from 3 January 2027.
- A ridealong is paid only if Amazon shows the named mentor on a ridealong that day.
- Route deductions first, then one damage claim, up to £50 a week. The rest is carried over.
- Pay never drops below £12.71 an hour. Each paid day and ridealong counts as 9 hours. App training pay is not used for deductions.
- From 1 April 2027 it stops until the new minimum wage is added. Hourly pay stops from 3 January 2027 until the rate is confirmed.

## Not built yet
Amazon invoice matching, approval lock, invoices and VAT, bank file, driver sign-in, bank and tax details, contract signing, recorded Right to Work and licence results.

Test the migration on a blank Postgres with `tests/database/stub.sql`, the migrations from 003 onward, then `tests/database/permissions.sql`.

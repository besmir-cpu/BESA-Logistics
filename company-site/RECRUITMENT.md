# Driver recruitment measurement

Owner-confirmed baseline on 30 November 2026: £600/week on Indeed produces about four drivers who actually start. This is approximately £150 per starter. The website's target is four starters per week at a lower acquisition cost; a redesign is not evidence that the target has been reached.

The confirmed base rate is £140.40/day before bonuses and VAT. Van hire for BESA delivery work, delivery fuel and vehicle insurance are included. Do not advertise VAT as extra take-home pay or imply guaranteed weekly earnings.

## Use the direct application page

The canonical job page is https://besalogistics.co.uk/drivers/. It contains the role, real Aylesford base, pay, included costs, short application and WhatsApp route. Do not send applicants to the office or private onboarding before an invitation.

Use these distinct links when sharing through existing channels. These are prepared links, not published advertisements:

| Channel | Application link |
| --- | --- |
| Existing Facebook profile or permitted local job groups | https://besalogistics.co.uk/drivers/?utm_source=facebook&utm_medium=social&utm_campaign=kent_drivers |
| Existing Instagram profile | https://besalogistics.co.uk/drivers/?utm_source=instagram&utm_medium=social&utm_campaign=kent_drivers |
| Driver recommendations | https://besalogistics.co.uk/drivers/?utm_source=referral&utm_medium=word_of_mouth&utm_campaign=kent_drivers |
| A printed van or handout QR code | https://besalogistics.co.uk/drivers/?utm_source=van&utm_medium=qr&utm_campaign=kent_drivers |

Do not add candidate names, phone numbers, emails or individual identifiers to campaign tags. Do not fabricate reviews, testimonials, urgency or job locations. No new advertising spend or social messages have been authorised or started by this website change.

## Count enquiries and starters separately

The existing Netlify `driver-application` inbox keeps form submissions, including campaign fields and optional self-reported source. Existing notifications go to `info@besalogistics.org` according to the previous deployment handover. Confirm current notification delivery in the hosting account. New fields appear for new submissions; earlier records retain their original fields.

The website does not automatically count visitors, WhatsApp sends, interviews or starters. Clicking a WhatsApp link is not an application. Source-aware WhatsApp messages are drafts for the applicant to send. Ask for the source if it is missing.

In the existing private recruitment tracker, record the enquiry source and whether the same person is contacted, eligible, interviewed, onboarded and actually starts. Deduplicate applicants using their contact details in that private tracker, never in this public repository. Keep notes on why suitable candidates do not proceed.

Each week compare:

| Measure | Calculation |
| --- | --- |
| Unique enquiries | Distinct people who submitted a form or sent a recruitment message |
| Starters | Distinct people from those enquiries who actually began driving |
| Cost per starter | Channel recruitment spend divided by that channel's starters |
| Enquiry-to-start rate | Starters divided by unique enquiries from the same intake cohort |

Hiring takes time, so allow each enquiry cohort to progress before comparing channels. Do not compare this week's enquiries with unrelated drivers starting this week. Include any paid promotion in website acquisition costs. Compare results with the £150 Indeed baseline before reducing Indeed spend.

## Discovery and upkeep

The single Aylesford job page contains `JobPosting` data and is in the sitemap. Verify domain ownership in Google Search Console, submit the sitemap and inspect `/drivers/` if the account is available. Structured data creates eligibility for job search features, not guaranteed indexing, rankings or applicants.

Keep the daily rate, included costs, hiring status and vacancy description current across the website and Indeed. Preserve the original `datePosted` for this posting. Remove or expire job structured data when no longer recruiting. Real team and van photographs can replace illustrative stock images when supplied with permission.

## Release verification

Use the repository's existing build and website checks. Review the Netlify Deploy Preview and its commit before merging. After publication, verify `/`, `/drivers/`, `/drivers/thanks/`, `/privacy/`, `/office/` and `/onboarding/`. A local or intercepted form test confirms the payload and validation, not email delivery; any necessary live test must be clearly labelled as a synthetic release test.

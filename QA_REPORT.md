# QA Report — Anjali's Homestay Booking Manager

**Test date:** 14 August 2026  
**Scope:** End-to-end reservation management, OTA actionables, conflict handling, cancellation/deletion, responsive behavior, authentication, and API hardening.  
**Environment:** Isolated agent preview with disposable QA bookings. Production booking data was not modified.

## Booking-source matrix

| Source | Expected manual block tasks | Result |
| --- | --- | --- |
| Airbnb | MMT, Booking.com | Pass |
| MMT | Airbnb, Booking.com | Pass |
| Booking.com | Airbnb, MMT | Pass |
| Manual | Airbnb, MMT, Booking.com | Pass |

All nine generated tasks were completed and persisted after reload. Reopening a task returned its booking to Partially Blocked immediately and completing it restored Fully Blocked.

## Defect log

| ID | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| QA-01 | High | Clearing and re-entering check-in could call date formatting with an empty value and crash the booking modal. | Added defensive date parsing and a conditional checkout minimum. |
| QA-02 | High | Editing a stay labeled every new OTA task as Update even when that OTA had never been marked blocked. | New tasks are now Block unless the target was the prior source or a completed block target. |
| QA-03 | High | Cancelling an OTA reservation omitted the source OTA from unblock reminders. | Cancellation now creates deduplicated unblock tasks for the source OTA and all completed target OTAs. |
| QA-04 | Medium | Replacing a Manual reservation could create an invalid "Unblock on Manual" task. | Release-task generation is restricted to Airbnb, MMT, and Booking.com. |
| QA-05 | Medium | Native browser confirmation made cancellation fragile and inconsistent on mobile. | Replaced it with an accessible in-app confirmation dialog with a safe default action. |
| QA-06 | Medium | The 30-minute overdue label did not refresh until another UI event occurred. | Added a minute clock while authenticated so overdue state updates automatically. |
| QA-07 | Medium | Logout cleared the local UI even when the server request failed, potentially leaving a valid cookie behind. | Local state is now cleared only after the logout API succeeds; failures remain visible and retryable. |
| QA-08 | Low | Actionable checkboxes and mobile row actions had undersized touch targets. | Increased mobile targets and modal controls to 44 CSS pixels where applicable. |
| QA-09 | Low | Cancellation confirmation did not explain exactly which OTA reminders would be created. | Clarified source-OTA and completed-target behavior in the dialog. |

## Flow coverage

- Login, masked PIN input, authenticated session restore, logout failure handling.
- Add bookings from Airbnb, MMT, Booking.com, and Manual.
- Correct task titles in the form `Block <Room> on <Platform> for <Dates>`.
- Optimistic complete/reopen behavior, persistence after reload, pending counters, and sync status.
- Date/room conflict warning, Go back with form preservation, and Replace existing booking.
- Guest-name-only edit, schedule edit, platform change, cancellation, and permanent deletion safeguards.
- Month, Week, and Day calendar modes; navigation; room filtering; booking details entry point.
- Booking filters and statuses; History records for create, edit, replace, action changes, cancel, and delete.
- Desktop layout and responsive mobile rules, including scrolling, stacked forms/cards, and touch target sizing.
- Same-origin mutation checks, JSON/content-size validation, signed HttpOnly SameSite session cookies, PIN brute-force throttling, security response headers, and restricted API access.

## Remaining operational note

Manual actionables intentionally remain necessary until supported OTA partner/calendar integrations are configured. Permanent Delete is restricted by copy to wrong/test entries; real guest cancellations should use Cancel booking so unblock reminders are preserved.

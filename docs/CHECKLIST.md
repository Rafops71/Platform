# Function checklist

Every core function this platform is supposed to perform, in plain words.

This file is the source of truth for the checks. `npm run checklist` prints a
tick/cross table against this list and **fails if any item has no passing
check** — so an item added here without one breaks the build, on purpose.

Evidence comes from both suites, and the table says which proved each item:

- **db** — an assertion in `sql/tests` named `Tn ItemNN …`. Where the
  prohibitions belong: row-level security, the rate limits, what one account
  cannot read. Proving those through a browser would test the screen, not the
  rule.
- **ui** — a Playwright test whose title contains `ItemNN`. Where the flows
  belong: the things a person does. The whole suite runs, not a tagged subset:
  a tag is a second thing to keep in step with the title, and a test that
  proves an item while sitting outside the tagged group would go silently
  uncounted — the one failure this report exists to prevent.

An item may be proven by either or both. It may not be proven by a suite that
did not run — if one fails to start, the report is INCOMPLETE and fails, rather
than quietly ticking from the other half.

Items marked **MUST NOT** are prohibitions. They are the most valuable tests in
the suite: this platform's product is controlled disclosure, so proving a thing
*did not* happen matters more than proving a button worked.

| # | Function | Kind |
| --- | --- | --- |
| 01 | An Operator can invite a person by email, and the invitation is sent | does |
| 02 | An invitation link cannot be used twice | MUST NOT |
| 03 | An invited person can register, and lands as pending, not approved | does |
| 04 | An Operator can approve a pending registration | does |
| 05 | An Operator can reject a pending registration | does |
| 06 | A person who is not approved cannot sign in | MUST NOT |
| 07 | Registration is refused unless the Terms are accepted | MUST NOT |
| 08 | The accepted Terms version and language are recorded | does |
| 09 | A member can sign in and sign out | does |
| 10 | A member can update their own contact details | does |
| 11 | A member cannot change their own role or status | MUST NOT |
| 12 | An email change requires the current password and confirmation | does |
| 13 | A password change requires the current password | does |
| 14 | A member can post a listing | does |
| 15 | A member can see, edit and withdraw their own listings | does |
| 16 | A member cannot edit or withdraw another member's listing | MUST NOT |
| 17 | Commodities and units are listed alphabetically, in the chosen language | does |
| 18 | A member can browse other members' listings | does |
| 19 | Browse never reveals who posted a listing | MUST NOT |
| 20 | Browse hides nothing but the poster's identity — verified, not assumed | does |
| 21 | A member can filter and search Browse | does |
| 22 | A member can add an alert for a commodity, with an exact quality if they wish, under the bell or from the Trade Board | does |
| 23 | Sorting the Trade Board never changes which listings it shows or how many it counts | does |
| 24 | A member cannot see another member's alerts | MUST NOT |
| 25 | An Operator cannot read members' alerts | MUST NOT |
| 26 | An enquiry about a listing goes to the Operator, not to the listing owner | MUST NOT |
| 27 | An Operator can forward an enquiry to the listing owner | does |
| 28 | The owner can reply, and the reply returns through the Operator | does |
| 29 | Neither party ever sees the other's identity or contact details | MUST NOT |
| 30 | A member's mailbox shows only their own conversations | MUST NOT |
| 31 | A member can declare which documents they hold, against a checklist | does |
| 32 | An Operator never requests a document, and the Operator's console and the member's screens offer no document request or answer | MUST NOT |
| 33 | No file is ever uploaded or stored — documents are declared only | MUST NOT |
| 34 | A member can download their own activity as a CSV | does |
| 35 | The activity overview on the member's profile screen contains only the member's own data | MUST NOT |
| 36 | The activity overview never names a counterparty | MUST NOT |
| 37 | A stale listing prompts its owner, who can renew it in one action | does |
| 38 | A member cannot fake how fresh their listing is | MUST NOT |
| 39 | A member cannot renew another member's listing | MUST NOT |
| 40 | An Operator sees an overview of what needs attention, and it agrees with the database | does |
| 41 | An Operator sees the activity log — who did what, when | does |
| 42 | An Operator sees week-by-week figures that agree with the database | does |
| 43 | A member cannot read platform-wide Operator figures | MUST NOT |
| 44 | An Operator can manage the commodity list | does |
| 45 | No introduction is ever made automatically — an Operator must act | MUST NOT |
| 46 | One account cannot flood the platform; Operators are exempt | MUST NOT |
| 47 | The whole interface switches language, and every list redraws | does |
| 48 | Emails are sent in the recipient's own language | does |
| 49 | An email that fails to send is retried, not silently dropped | does |
| 50 | No member can read another member's private data by any route | MUST NOT |
| 51 | A caller with no account can reach nothing but their own invitation token | MUST NOT |
| 52 | The audit log and the Operator feed cannot be written by hand | MUST NOT |
| 53 | A member can be deleted: their own content goes, the record of what happened stays, and the other party is untouched | does |
| 54 | A member who has forgotten their password can set a new one, and the old one stops working | does |
| 55 | The reset form never reveals whether an address has an account | MUST NOT |
| 56 | Nobody can create an account without a valid invitation | MUST NOT |
| 57 | Only an Operator can produce a password recovery link for a member | MUST NOT |
| 58 | Text a member types is shown as characters, never run as code | MUST NOT |
| 59 | A member who is not approved cannot read the market, however they ask | MUST NOT |
| 60 | When the Platform cannot be reached, a member is told so in plain words | does |
| 61 | A tab left open cannot undo work done elsewhere, and a dead session is not hidden | MUST NOT |
| 62 | A member who has signed the Terms once is never held at sign-in or asked to sign again when the Terms change; they are emailed a summary of the changes and a link | does |
| 63 | A signed acceptance is never lost or rewritten, even when the member is deleted | MUST NOT |
| 64 | A PO box is never accepted as a signing address | MUST NOT |
| 65 | A member can never write their own signing record | MUST NOT |
| 66 | A listing is never published without the poster's role, both document answers and the truth tick | MUST NOT |
| 67 | An offer more than two steps from the principal is never accepted | MUST NOT |
| 68 | Browse shows the poster's role and documents line, never the mandate or the chain | MUST NOT |
| 69 | The truth tick is stamped with the server's time, and changing a listing asks for it again | does |
| 70 | A deal file opens by itself when an Operator first forwards a negotiation, one per pair | does |
| 71 | Members never see or change deal files or their outcomes | MUST NOT |
| 72 | A deal file or its history is never deleted or rewritten; every change keeps the old answer, who and when | MUST NOT |
| 73 | A member can never read a scorecard, their own or anyone's | MUST NOT |
| 74 | Scorecard figures are counts of what Operators recorded, kept apart by side | does |
| 75 | An Operator sees deals opened, introduced, closed and fallen through, period by period | does |
| 76 | Help questions are available only after sign-in, never on the sign-in or start pages | does |
| 77 | A new member sees the welcome page once, at their first sign-in, in their own language; it never comes back | does |
| 78 | The Operator cannot edit a message; a message with contact details is shown with them in red, cannot be forwarded, and the member is asked to rewrite it; a message that breaks the rule on respectful communication is sent back the same way with that reason; the original is never delivered and stays in the Operator-only log | does |
| 79 | Every approved Operator is emailed when a member sends a message, and the email carries none of the message | does |
| 80 | The film is on the registration page, shown only with a valid invitation, in English or Spanish to match the page; nothing of it is fetched before it is pressed; the sign-in page has no film | does |
| 81 | A member who signs the Terms gets one receipt email, in their own language, and re-saving a signed acceptance sends no second one | does |
| 82 | A member can recommend a candidate, and only the Operator sees it | does |
| 83 | A member can never have more than 5 open recommendations | MUST NOT |
| 84 | A member never sees another member's recommendation | MUST NOT |
| 85 | The Operator can invite from a recommendation, and the invitation names the referrer | does |
| 86 | Declining a recommendation does not tell the referrer | MUST NOT |
| 87 | A member can never read, change or delete another member's recommendation | MUST NOT |
| 88 | When new Terms are published, every approved member is emailed a summary of the changes and a link, once | does |
| 89 | The Operator can read every listing field a member sees in Browse, and translate the free text | does |
| 90 | The Operator can read both listings of a match suggestion, and translate their free text with one control | does |
| 91 | The Operator can read the listing a deal file is about, and translate its free text | does |
| 92 | Pending approvals and the member list show each member's job title, signing capacity and language | does |
| 93 | The Operator's approvals and member list never show a member's postal address | MUST NOT |
| 94 | On a Sell offer a broker or mandated intermediary is asked whether it has viewed the documents it ticked, a principal whether it holds it, and the answer is stored | does |
| 95 | Browse shows the supporting documentation line in the words of the listing member's role, and never shows a principal's older yes or no answer | does |
| 96 | The Operator's Read panel shows the listing member and the supporting documentation in the same words as Browse | does |
| 97 | Existing documentation answers are never deleted, mapped or rewritten by the change of question | MUST NOT |
| 98 | The words of the documentation fields never say or imply that a document was verified by the platform, the Operator or anyone else | MUST NOT |
| 99 | There is no download of a member's activity any more: no button, no link, no code that makes a file | MUST NOT |
| 100 | The profile screen shows everything the member's activity record holds, newest first, the latest 50, with a Show more button for older ones | does |
| 101 | The language a member chooses is saved on their profile in order: pressing language buttons quickly leaves the profile on the last choice, so notification emails come in the language last chosen | does |
| 102 | A listing's documents status is shown once: the member's claim, or "No supporting documentation stated" when there is none, never both; a Buy request shows no documents line at all; there is no fixed "Document exchange" line | MUST NOT |
| 103 | A listing's window has no Translate button (the translation of its free text is automatic, with a Show original link), and Contact sits on its own line | does |
| 104 | A closed listing never appears in Browse, for anyone; the member who posted it still sees it in My listings and the record is kept | MUST NOT |
| 105 | On Post a Listing the role question comes directly below the listing type, and a Sell offer's Principal option carries only the seller's half of its words | does |
| 106 | The Documentation Available list on the Sell form is the owner's fourteen items in three sections, with CIS directly below KYC | does |
| 107 | A listing can carry a reference price (a benchmark, a premium or discount, an amount or a percentage) and is worded exactly "Price: LME + 120 USD per metric ton" / "Price: Brent - 3%" / fixed "9,500 USD per metric ton" in Browse, the Operator's Read panel and Spanish; a half-filled price is never stored | does |
| 108 | Gold (Bullion and Doré), Silver, Platinum and Palladium are in the commodity drop-down | does |
| 109 | The member chooses the reference price and the unit themselves: nothing is pre-selected or suggested, Bushels is no longer offered, and a listing that already stores it still shows it | does |
| 110 | The member's menu bar reads Home, Trade Board, My Listings, Post a Listing, Mailbox, Help, with no Notifications or Profile button; the bell and the member's name sit together in the header, the name opens the Profile and the bell opens Notifications | does |
| 111 | The number beside Mailbox is the messages forwarded to the member that they have not opened (a denied message and a message the member wrote never count), opening a message clears its own one (looking at the list reads nothing), and one member's reads never touch another's | does |
| 112 | The Notifications page shows only the four kinds (a match, a reminder, a status change, an approved registration) and never mail; the bell's red number counts only the unread ones of those four | does |
| 113 | A member lands on Home after signing in: the banner "Your desk" with the tagline "Where opportunity meets discretion", five icon buttons that open Trade Board, My Listings, Post a Listing, Mailbox and Help (no Notifications button: the bell covers it), and the "Your Activity" box, and nothing else on the page | does |
| 114 | "Your Activity" on Home is right: Active Listings counts only listings that are available or in negotiation, Unread Messages is what was forwarded and not yet opened, and Last Login is the sign-in before the current one | does |
| 115 | A member whose alert matches a new listing is told once on the bell's Notifications page, in the decided words (line 1: New listing matches your alert "{name}", line 2: {ref} · {commodity} · {quantity} {unit} · {incoterm}); the poster of the listing, a member whose alert does not match, a member who cannot see the listing, and a closed listing never produce a notice, and no member is told twice about one listing | does |
| 116 | The Trade Board shows one list with both sides, narrowed by a filter "All · Sell · Buy" that starts on All, as a table of Ref. No., Type (a SELL or BUY tag), Commodity, Qty, Incoterm, Price and Posted, filtered by Commodity, Incoterm and Status and ordered by Sort, with no origin or destination filter or column | does |
| 117 | A row of the Trade Board opens a window with all of the listing's details (origin or destination, quantity, incoterm, price, specification, notes, the listing member's role, the documentation line, status and date posted), and its one button says "Contact seller" on an offer and "Contact buyer" on a request and never mentions the Operator | does |
| 118 | My Listings is a table of Ref. No., Type, Commodity, Qty, Incoterm, Price, Status, Updated and a ••• column, under tabs with counts (All, Available, Negotiation, Closed with archived listings under it), each tab holding exactly its own listings, with the price worded as the Trade Board words it | does |
| 119 | Every row of My Listings has a ••• menu with Edit, Renew, Close and Remove (a closed listing has no Renew or Close), and each does what it says | does |
| 120 | The alerts are under the bell, and My Listings has only its four tabs | does |
| 121 | The Mailbox shows the list of messages on the left and the opened message on the right (its full text, the Operator's translation where there is one, and Reply for a message received); the search box narrows the list to the messages that match and says so when none does | does |
| 122 | An unread message is shown pale blue with a filled dot and a read one white with an empty circle; opening a message makes it read, lowers the red number beside the Mailbox title and the number in the menu by one, and stays read after a reload; a message the member wrote is never unread | does |
| 123 | On a phone the list fills the screen, tapping a message opens it full screen with a Back button that returns to the list, and neither view scrolls sideways | does |
| 124 | The two lines the owner removed ("All messages go through the Operator ..." on the Mailbox and "Your message goes to the Operator ..." in the message window) appear nowhere on the member's screens | MUST NOT |
| 125 | When a poster saves a new listing or an edit, the page asks once for that listing's free text to be translated into the other language and stored (naming only the listing and the mode, never text or a language); the save succeeds and shows nothing different whatever the answer; only the owner can ask; a listing with no words in its free text asks for nothing | does |
| 126 | A reader whose language differs from the poster's sees the stored translation of the listing's free text by itself in the listing window, with a Show original link to the poster's own words; when no translation is stored, or the service is down, the original is shown as typed and nothing is said | does |
| 127 | Each known commodity is shown to a Spanish reader under its fixed Spanish name (Trade Board table and window, the commodity filter, New listing, My Listings, saved-search labels) and to an English reader under the English name; the name stored and filtered on stays English; a commodity typed under "Other" is shown as typed; the lists are alphabetical in the language on screen | does |
| 128 | The read-only translation mode never returns text of a listing the reader may not see (a stranger, a pending member, a member who has not signed the Terms, another member's closed or archived listing), returns only stored translations made from the current text, takes no hourly slot, spends no units and calls no translation service; the function never takes text from the page, only a listing id | MUST NOT |
| 129 | When a listing is saved, the language its free text is in is taken from the text when the text is clearly English or Spanish (an offline rule that is never wrong on the samples and says "not sure" for codes, numbers and short product words), and otherwise from the poster's page language; "not sure" never overrides anything, nothing a member sees changes, and the text goes nowhere but the translator | MUST NOT |
| 130 | A test run leaves none of its own audit rows behind (not by account, listing, message or notification), and does not remove audit rows or notifications of accounts it did not create | MUST NOT |
| 131 | An alert keeps the side (Sell offer or Buy request) and the incoterm it was added with, alerts that differ only by one of them are both kept, and a new listing notifies only the members whose alert names its side and incoterm (or names none) | does |
| 132 | The ••• menu of a listing offers Renew only while the listing is Available: never on Negotiation, Closed or Archived; the 30-day "still available" question follows the same rule | MUST NOT |
| 133 | A member's message is never lost because an Operator account is removed at the same moment. | MUST NOT |
| 134 | A member who taps a notice on the bell's Notifications page that is about a listing opens that listing, and an unread notice is marked read by the same tap; a notice with no listing, or whose listing is closed or removed, is only marked read: the page does not change and no error is shown | MUST NOT |
| 135 | A member never sees the Contact button on a listing they posted themselves, in the Trade Board window or in the window a notice opens, while another member opening the same listing does | MUST NOT |
| 136 | A listing's specification, price conditions and notes never carry an email address, a web address or a phone number: the form shows "Contact details are not allowed. The Operator connects you.", nothing is saved, and the other members are sent no email carrying the text | MUST NOT |
| 137 | My enquiries lists every listing the member pressed Contact on, with its reference number and commodity, and exactly one of two states: "Sent to the Operator" or "The Operator replied"; it shows no counterparty, no refusal and no other Operator decision, and a member sees only their own | MUST NOT |
| 138 | A member never learns the Operator's handling of a message they sent: in the Mailbox, and through the database interface, a sent message shows only "Sent to the Operator" or "The Operator replied", never Ignored, On hold, Denied or Pending Review | MUST NOT |
| 139 | A listing, or the new text of an edit, is never shown to another member before the AI check has passed it: not in the Trade Board, not through the database interface; the poster sees "Your listing is pending approval." while it waits, and after an edit the old approved text stays the one others see | MUST NOT |
| 140 | When the AI check gives no answer (the AI is down or answers badly), the listing stays held and is never published | MUST NOT |
| 141 | A listing the check refuses is never shown to other members, and its poster sees only "Contact details are not allowed. The Operator connects you." with no reason | MUST NOT |
| 142 | A listing the AI is unsure about, or has not answered yet, waits in the Operator's "Listings to check"; Approve publishes it, Refuse keeps it held with the same red line to its poster | does |
| 143 | A member is never emailed about a message except when the Operator replies to them or forwards a message to them, and that email never carries a listing, a counterparty, a reference number or any message text; and the platform never emails a test account | MUST NOT |
| 144 | When the Operator replies to a member or forwards a message to them, the member gets one email, in their own language, saying only "You have a new message on MyPlatform. Sign in to read it." | does |
| 145 | In the Operator's "Listings to check", Refuse does nothing until the Operator answers Yes to "Refuse this listing?"; answering No leaves the listing waiting, and Approve needs no question | MUST NOT |
| 146 | The Trade Board window never names a document the seller did not tick, and a Buy request never shows a documents line; a member still cannot read another member's document list directly | MUST NOT |
| 147 | A Sell offer's Trade Board window shows the names of the documents the seller ticked as one line, in the reader's language, beside the existing yes/no statement line | does |
| 148 | A Sell offer whose seller ticked at least one document shows one small grey line under the commodity name on the Trade Board row: "Documents stated by seller", a dot and the statement date as a short day and month | does |
| 149 | The Trade Board never puts the documents line on a Buy request, never on a Sell offer with no document ticked, and never shows a count of documents | MUST NOT |
| 150 | The words verified, checked and trusted (and their Spanish forms) never appear on the Trade Board's documents line or its filter | MUST NOT |
| 151 | The Trade Board's documents filter starts on "All offers", and "Only offers with documents stated" only narrows the list: it never changes the order and never ranks by documents | does |
| 152 | Only the admin appoints a senior stand-in, and only a senior stand-in appoints the junior stand-in (the admin does not appoint a junior); a junior stand-in and a member can appoint nobody | MUST NOT |
| 153 | There are never more than three Operators, the admin included: the admin and two senior stand-ins, or the admin, one senior and one junior, and a fourth is refused whoever asks | MUST NOT |
| 154 | No one can demote the admin, and the admin's profile cannot be deleted | MUST NOT |
| 155 | A stand-in cannot change the account of anyone of the same or a higher rank (a junior not the senior or the admin, the senior not the admin), and cannot suspend themselves | MUST NOT |
| 156 | Only the admin and a senior stand-in can delete a member; a junior stand-in cannot, and no one can delete the admin's account or their own | MUST NOT |
| 157 | No recovery link is ever made for the admin's account; only the admin makes one for the senior stand-in; a junior stand-in makes them for members only | MUST NOT |
| 158 | No one signed in, the admin included, can edit or delete an activity-log entry, and the orphan clean-up no longer removes any; stand-ins can read the log | MUST NOT |
| 159 | The admin appoints up to two senior stand-ins and a senior appoints the junior; the admin turns any stand-in back into a regular member, and demoting the senior leaves the junior in place; each change is written to the activity log | does |
| 160 | A junior stand-in still does the day-to-day Operator work on members: suspending and reinstating a member | does |
| 161 | A senior stand-in can never create a senior or an admin, and one senior stand-in cannot demote, suspend, delete or make a recovery link for the other | MUST NOT |
| 162 | A member a senior stand-in deleted can be restored by the admin only, and only the admin can see that member or the restore; no one can bring a member back or put one on hold by a direct write | MUST NOT |
| 163 | A member a senior stand-in deleted is gone for good after 30 days, the login with the profile; the admin's own delete is final at once | does |
| 164 | While a member is on hold after a senior stand-in deleted them, their listings are not shown to any other member or any Operator but the admin, and they come back by themselves if the admin restores the member | MUST NOT |
| 165 | A senior stand-in can demote, suspend, delete or make a recovery link for only the junior they appointed themselves; any other senior, or any senior once the appointing senior is gone, cannot; the admin always can | MUST NOT |
| 166 | A member on hold leaves no trace for any stand-in: not in the scorecard, the listing checks, the candidate recommendations, the invitations, the messages; and no email and no notification is ever stored for them, the admin's included | MUST NOT |
| 167 | While a member is on hold, no other member can read their messages: a member who was forwarded one sees only "Messages from this member are unavailable while their account is under review."; only the admin can read them, and they are shown again when the admin restores the member | MUST NOT |
| 168 | A senior stand-in cannot delete a member without typing a reason; the reason is kept with the hold and the admin can read it; the held member gets exactly one email giving that reason, from the platform with Reply-To the owner's platform address (operator@myplatform.trade), and every other email to a held member is still blocked | MUST NOT |
| 169 | When the admin restores a member, exactly one email goes to them ("your access is restored", Reply-To the owner's platform address), and the old "registration approved" email and notice are not sent again | MUST NOT |
| 170 | The admin cannot delete a member without typing a reason; one email giving that reason goes to the member before the account is removed, so the address is still known, with no reply invitation and Reply-To the owner's platform address | MUST NOT |
| 171 | In the Operator console only the admin and the senior stand-in are offered Delete, only the admin is offered Restore member, and nobody is offered Delete for a member who is already on hold | MUST NOT |
| 172 | Aluminum Ingots A7 and A8, Gold Bullion and Gold Doré, Petroleum Coke Fuel Grade and Calcined, and Ferrochrome High Carbon and Low Carbon are eight separate commodities; an offer of one is never matched with a request for the other; and splitting them changed no listing | does |
| 173 | An offer or a request cannot be posted without its Specification / Grade, and spaces alone do not count; only Aluminum A7 and A8 may leave it empty, because the name says the grade; for gold a purity must be chosen from a list (doré 95% down to 70%; bullion 99.5%, 99.9%, 99.99% or another) | MUST NOT |
| 174 | A new listing never emails a member who has no alert for it; a member with a matching alert gets one email for that listing, and the Operator gets one | MUST NOT |
| 175 | An alert whose email is off, by its tick or by the "Stop emails for this alert" link, sends no email and still gives the notice; the link works without signing in and changes nothing else | does |
| 176 | An alert is never sent a listing that is only near: another quality, a commodity that merely contains the word, or the other side | MUST NOT |
| 177 | An alert email never says anything about the listing except its reference: no commodity, quality, quantity, price, place or poster | MUST NOT |
| 178 | Nobody can change a message after it is sent, not a member and not an Operator account: its text, subject, sender, listing and time stay as they were sent, on the screens and through the database interface | MUST NOT |
| 179 | An email to a test account, or about a listing a test account posted, never leaves, from the database timer or the backup sender; every other email does | MUST NOT |
| 180 | When a member is deleted, every message that was forwarded to or from them is kept, with names, companies, dates and listing; if it cannot be kept the member is not deleted; only the admin account can read what is kept and nobody can change it | does |
| 181 | A deal cannot be marked introduced, or closed as done, without the date the commission agreement was signed, and that date cannot be in the future | MUST NOT |
| 182 | A member cannot post or change a listing without a Specification / Grade by going around the form; only Aluminum A7 and A8 may leave it empty | MUST NOT |
| 183 | The e-mail address and the sign-in account of a profile, a hold and an appointment are written by the platform only: no Operator and no member can change them by a direct write, one address belongs to one profile, and a recovery link is judged by the account that signs in with the address | MUST NOT |
| 184 | A member cannot take the "waiting" mark off a listing, choose its reference or its date, or send a message that skips the Operator's queue; a false date does not get round the hourly limits | MUST NOT |
| 185 | An answer of the AI check, or an Operator's approval, about a text that has been changed since never publishes the new text | MUST NOT |
| 186 | Contact details are refused in every text field of a listing, and anything a member writes that is not on the platform's own lists is checked before others see it | MUST NOT |
| 187 | While a member is on hold, a stand-in finds no notification, forward, Terms acceptance, match or log line of theirs, and another member reads neither a forwarded text nor its translation | MUST NOT |
| 188 | Deleting an Operator's account never removes the messages they forwarded from a member's Mailbox, nor the invitations they sent | MUST NOT |
| 189 | When a listing, or a changed text of a published one, starts to wait for approval, every Operator is sent one e-mail with its reference and commodity and never the name of the member; it is on "Listings to check" at once, and All Listings shows a red dot while anything waits | does |
| 190 | An edit of a published listing that has to be read waits as a whole: until the decision everybody else sees the complete old offer (price, currency, unit, quantity, documents), an approval shows the complete new one at once, a refusal leaves the old one; the form opens with the waiting edit | does |
| 191 | A button that says "Post a Listing" always opens an empty form: an edit that was left half way is never overwritten by a new listing | MUST NOT |
| 192 | A member who is asked to sign the Terms can sign out and switch language on that page, and signs the text of the language shown | does |
| 193 | An invitation that is sent again goes out in the language it was made in | does |
| 194 | The 30-day reminder never asks about a listing its owner confirmed or changed in the last 30 days, and never makes a listing look confirmed | MUST NOT |
| 195 | The AI's opinion on a waiting listing never publishes or refuses it: it stays waiting until the Operator decides, the Operator sees the opinion beside it, and its owner is told nothing of it | MUST NOT |
| 196 | A half-written new listing is still there when its member comes back from another page, and is gone after it is posted, cancelled or signed out of | does |
| 197 | While a member is suspended nobody but the Operator sees their listings, on the Trade Board, by their number or through an alert; they are back unchanged when the member is reinstated | MUST NOT |
| 198 | No page of the app runs a script that is not our own, and no other website can show a page of the app inside its own | MUST NOT |
| 199 | One tick box, whose words follow the chosen role and Sell or Buy, must be ticked before a listing is published; no role chosen, no box; a change of role or type clears the tick | does |
| 200 | A broker or mandated intermediary who ticks no document is not asked about documents, and other members read "No supporting documentation stated" | does |
| 201 | The Operator cannot put a member's message away unanswered: the Mailbox has no Ignore button; a message for another member offers Forward and Reply, a member's answer to the Operator offers Reply alone, says "Answer to you" and is not counted as waiting | MUST NOT |
| 202 | A member who is suspended or on hold while a page is still open reads, changes and removes nothing any more from that moment, not even their own listing; after reinstatement everything is theirs again | MUST NOT |
| 203 | When a member is deleted, a closed file keeps who they were, the reason, who deleted them and when, their listings in full, their messages that were never forwarded and which deal files were theirs; if it cannot be written the member is not deleted; only the admin account can read it and nobody can change it | does |
| 204 | The Operator sees on every message in the Mailbox, and in the Forward window, who wrote it and who it is for (person, company, and the role stated on the listing), and on every match the member behind each listing; the members still never see each other's name | does |
| 205 | A member is never sent the code of the member who wrote to them: the database refuses the writer of a message to everyone but the Operator | MUST NOT |
| 206 | A member closes their own account from their Profile, at once and without anybody's approval: the sign-in and the listings are gone, and Cancel closes nothing; nobody can close somebody else's account this way | does |
| 207 | The closed file of a member who closed their own account says so first, with their reason if they gave one; for anyone else it says no such thing | MUST NOT |
| 208 | Silver (Bullion, Doré), Antimony (Ingots, Concentrate) and Iron Ore (Fines, Lump, Pellets, Concentrate) are eight separate commodities; an offer of one is never matched with a request for another; and splitting them changed no listing | does |
| 209 | Saving one deal file keeps what the Operator has typed and not yet saved in the other deal files | does |
| 210 | After asking for a password link, a member can open the form again and correct the address | does |
| 211 | The commodity chosen on the Trade Board stays chosen when the member changes the language | does |
| 212 | Escape closes the message window and sends nothing; what was typed is still there when it is opened again for the same listing, and never for another | MUST NOT |
| 213 | An amount or a date in a listing or a message is not taken for a phone number: "10000-15000 MT per month" and "Shipment 15.01.2027 - 28.02.2027" are saved and can be forwarded, while a phone number next to one is still refused | MUST NOT |
| 214 | A tick or an answer left in one listing never stands in another listing the member opens to edit after it | MUST NOT |
| 215 | When a listing's document ticks cannot be read, the edit form does not open with empty boxes: it stays shut and says "Could not load listing.", and the ticks are kept | MUST NOT |
| 216 | When a listing's document ticks cannot be saved, the member is not told "Listing saved.": the form says "Your document selection was not saved. Please press Save Listing again." and stays filled in, and pressing it again never makes a second listing | MUST NOT |
| 217 | A price typed as "9.500" is shown as "9.500", never as "9.5" | MUST NOT |
| 218 | What an Operator typed in a deal file and did not save is still there after a look at another page | does |
| 219 | Saving a deal file sends only what was changed in it: a newer note written from another seat is not overwritten | MUST NOT |
| 220 | Close and Remove on My Listings ask for a confirmation first: without a yes nothing changes, and a closed listing has no way back | MUST NOT |
| 221 | A buyer filling in the listing form is spoken to about a request, never an offer: the role question and the messages under it follow Sell or Buy, also after a language change | MUST NOT |
| 222 | The button under the listing form says "Post Listing" for a new listing and "Save Listing" for a change to an existing one, also after a language change | does |

## Open questions on this list

**Item 20 — the documents are wrong, and so was an earlier reading of them.**
`HANDOFF.md` states that Browse withholds `specification`, `price_conditions`
and `notes`, and generalises origin to a region. Neither is true.
`get_public_listings()` returns all three fields verbatim, and the origin is
returned unchanged — the column is merely aliased to `region`. Checked against
live data: a listing with origin `belgium` is shown as region `belgium`.

So Browse withholds exactly one thing: the poster's identity. Item 20 is
written to that, because a test must assert what the code does. This is the
intended disclosure: the owner decided it on 19 Oct 2026 and confirmed it on
8 Dec 2026, choosing to keep the exact origin/destination country with no
coarsening (`docs/AGREED-2026-12-08-browse-origin-country.md`; item 2 in
`HANDOFF.md` is closed). Item 20 therefore needs no change. Should the owner
ever want origin coarsened, that is new work and a new item — not a test to be
written as though it already passed.

**Item 46 — also proven under concurrency.** The database and browser suites
each use a single connection, and this prohibition cannot fail on one
connection. `npm run stress` posts from 24 sessions at the same instant, which
is how the hole was found on 2026-10-11: all 24 were accepted against a limit
of 20, because each counted the others' rows before any had committed.
`sql/019` serialises the check per member. A prohibition that holds only when
nobody hurries is not a prohibition.

**Items 48 and 49 — may not be verifiable yet.** The Resend sending domain is
unverified, so mail only reaches the account owner's own address. These are
marked `blocked` in the report rather than ticked. A blocked item fails the
gate exactly as a cross does: an unprovable function is not a working one.

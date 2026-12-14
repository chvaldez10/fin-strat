# How the monthly money planner works

Money Flow opens to Activity, a graph of the selected month's recorded
transactions. It opens to **All accounts** when the URL has no account
selection. Each bank or credit account has its own view. The scheduled canvas and **Monthly plan** handle
planning and keep the optional yearly view.

This guide describes the running architecture. The
[refactor plan](../plans/monthly-money-planner.md) records the product decisions;
the [Convex integration record](../plans/money-flow-convex-integration.md) covers
authentication and deployment configuration.

## Explore a month

Choose an account and month in **Activity**. Bank and credit accounts share the
same switcher. **Add account** opens the account editor and selects the newly
created account once it appears in the live query.

**Household bills** and **Expenses** each open a canvas from the account
overview. Household bills has separate cards for mortgage, home insurance,
and other payments in that category. **Log bill** preselects the Household
bills category. The Expenses canvas groups groceries, subscriptions, and
other spending. Select a card to see its recorded and scheduled payments, or
select **Overview** to go back.

Use **Map expense** on the overview to choose an expense group and paying
account for a named card. Inside **Household bills**, **Add bill** already
selects the group. Enter an optional per-payment amount, choose the first
payment date, and select one time, every two weeks, or monthly. The card
shows scheduled payments and the monthly plan uses the same amounts.
For an existing bill card, select it and choose **Plan payment**. Record
each posted payment separately from the card. Cards stay on the account
across months. **Add group** creates another branch, and **Add income** records
income for the chosen month.

Custom groups and named items are separate Convex records indexed by owner
and account. Items point to either a custom group ID or a built-in group key.
Recorded transactions can reference an item by ID. The transaction still owns
the amount and posted date, so the canvas and monthly totals use the same
records. Existing categories, schedules, and transaction rows remain valid.

Each subscription charge in the selected month has its own dated card
directly on the **Expenses** canvas. A recorded transaction linked to a
scheduled charge takes over the same card. A schedule without a charge in
the selected month appears on the **Subscriptions** page. For subscriptions
with a charge that month, **View on canvas** opens Expenses on the paying
account or **All accounts** for unassigned charges.

The planner keeps a stable occurrence key for each scheduled charge. A
recorded transaction still links to the same payment after a schedule edit.
Regeneration preserves linked, paid, and manually changed payments, and checks
the final row count before writing. Forecasts account for occurrences moved
to another month. The yearly view loads one summary per month.

**Total spent** includes recorded household bills and everyday expenses,
with refunds deducted. Scheduled charges and credit-card payments show their
planned amounts separately from recorded amounts. Uncategorized expenses have
their own branch.

| View         | Recorded amounts shown                                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Bank account | Purchases net of refunds, card payments, and money out. Money out also includes outgoing bank transfers and savings contributions. |
| Credit card  | Purchases net of refunds and payments received.                                                                                    |
| All accounts | Combined purchases net of refunds, card payments shown separately, and income received.                                            |

Purchases are attributed to the account that paid the merchant. A bank-to-card
payment shows up as money leaving the bank and as a payment received on the
card. The combined spending amount counts the original purchase once.

Use **Log expense** or **Import statement** to add actual activity. **More**
includes upcoming payments, monthly amounts, and other recording actions. In
**Upcoming payments**, **Log transaction** pre-fills a posted amount and date
from the schedule. Once recorded, the occurrence leaves the scheduled list.
Account balances are manual snapshots with balance dates on the account pages.

### Review bank and card activity

Choose **Import statement** for a single account. The CSV needs Date,
Description and Amount columns, YYYY-MM-DD dates, and signed CAD amounts. Pick
the sign used for money out and verify the preview. The import includes up to
500 rows from the selected month and reports rows from other months. Review each
imported row to categorize and log it, match a transaction already recorded
with the same account side, date and amount, or ignore it. An imported row
affects spending after it is logged. Both sides of a transfer can match the
same recorded transaction. When available, include a Transaction ID column
so repeated imports can distinguish separate charges with identical details.
Rows without IDs use the visible fields and occurrence count for deduplication.

**Reviewed through** is a date you confirm after checking your accounts. A new
unreviewed import on or before that date clears the confirmation. The app
supports manual entry and CSV review.

```mermaid
flowchart LR
    File["Bank or card CSV"] --> Review["Needs review"]
    Manual["Log activity"] --> Ledger["Recorded transactions"]
    Review -->|Categorize or match| Ledger
    Schedule["Scheduled payment"] -->|Log transaction| Ledger
    Ledger --> Totals["Monthly canvas totals"]
    Amounts["This month's limits and allocations"] --> Totals
```

`plannerActivity` owns the activity mutations. The additive
`moneyActivityEntries`, `moneyActivityMonths`, `moneyActivityCategories` and
`moneyActivityImports` tables preserve existing plans, statements and account
records. Existing scheduled amounts remain in the plan. Actual totals start
with transactions you record. Activity positions use their own layout under the
existing canvas lease. The activity and scheduled canvases share
`PlannerCanvasFrame` for panning, zoom, selection and layout persistence.

## Start with the pages

All paths below start with `/dashboard/watchlist/money-flow`.

| Path                    | What the page does                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `/`                     | Monthly activity canvas for a bank account, credit card, or all accounts.                                           |
| `/upcoming`             | Scheduled bank canvas with account switching and salary coverage.                                                   |
| `/planner`              | Monthly cash forecast, payday timeline, scheduled payments and optional year view.                                  |
| `/recurring`            | Manage bills, subscriptions, savings contributions, income and transfers with purpose filters.                      |
| `/subscriptions`        | Opens Recurring with the Subscriptions filter and the same month.                                                   |
| `/accounts`             | List bank and credit accounts, keeping cash and money owed separate.                                                |
| `/accounts/[accountId]` | Update a manually recorded balance and review payments. Credit accounts show statement amounts and scheduled dates. |
| `/[accountId]`          | Monthly canvas for a bank account. Existing canvas URLs still work.                                                 |

The month is kept in the URL as `?month=YYYY-MM`; without a selection, the planner
uses the browser's current month. Page navigation preserves the selected month
where supplied. The server checks supported dates independently.

The Money route has a persistent `layout.tsx`. It mounts `PlannerProvider` and
`MoneyWorkspace` once, above the individual pages and their loading boundaries.
`MoneyWorkspace` owns `MoneyNavigation`: wide layouts show tabs; narrow layouts
show the current page with a navigation dropdown. The selected page comes from
the pathname. Account details belongs to the canvas account toolbar.

`PlannerProvider` keeps the selected month's live Convex subscription and bank
metadata subscriptions active while moving between Money pages. `usePlanner`
and `usePlannerMetadata` read that context instead of starting page-owned copies.
The provider waits for an explicit `ready: false` query result before initializing
a month. Loading query data alone does not start a mutation.

Navigation uses Next.js client links with full-route prefetching in production.
Clicking the current top-level destination is a no-op; links from nested account
pages still return to the account list. Browser Back/Forward and month links keep
working. A cold route can show a small content-only loading state while the nav
remains mounted. First visits still need route code and initial data; localhost
development mode does not perform Next.js automatic link prefetching.

The provider is scoped to this route layout, with no module/global finance cache
or local-storage copy. Leaving Money tears down its subscriptions. The canvas
editor still unmounts when leaving its page and checks its server lease again on
return; keeping reads warm must not keep an inactive editor's write permission.

```mermaid
flowchart TD
    Layout["Persistent Money layout"] --> Provider["PlannerProvider: live month + metadata"]
    Provider --> Workspace["MoneyWorkspace: persistent navigation"]
    Workspace --> Page["Selected page or content loading state"]
    Page --> Context["usePlanner / usePlannerMetadata"]
    Context --> Provider
```

`MonthlyBudgetSummary` presents the same income, expenses, savings and remaining
amounts in both views. The canvas and monthly wrappers supply the same calculation
and use `className` to fit their surroundings. The summary includes all accounts;
the payment-list account filter only filters rows.

Monthly plan keeps the payment list visible. Cash carryover, salary/savings
schedules and next month's dates are collapsed disclosures. Less frequent actions
(salary setup, review and the optional year view) live in the actions menu.

Planner filters and editors reuse the existing Radix `Select` primitive from
`src/components/ui/select.tsx`, also used by bank setup. Form selections use
`Select`; navigation and action menus use the existing `DropdownMenu` components.
Neither shared primitive imports Money routes or financial data.

`ScheduleCollectionPage` owns the category filter and editor state;
`ScheduleCollectionList` renders the rows and their next scheduled dates. Their
props are read-only. Independent database operations run in awaited batches;
save queues and browser-import batches use ordered asynchronous continuations
so a lint cleanup cannot make revision-dependent writes concurrent.

```mermaid
flowchart TD
    Month["Monthly plan"]
    Bills["Recurring payments page"]
    Subs["Subscriptions page"]
    Accounts["Bank and credit account pages"]
    Canvas["Primary monthly canvas"]
    Records["Shared records: accounts, schedules and individual payments"]
    Rules["Pure rules: recurrence, salary coverage and carryover"]
    Server["Convex: ownership, revisions and storage"]

    Month --> Records
    Bills --> Records
    Subs --> Records
    Accounts --> Records
    Canvas -->|Projects records into elements| Records
    Records --> Rules
    Records --> Server
```

The monthly details page at `/planner` does not need React Flow to load. The
yearly table is dynamically loaded only when opened. `CanvasHomePage` selects a
bank account and reuses `PlannerCanvasPage`, which also serves the existing
account canvas URLs. The bank choice is remembered in the scheduled canvas URL as
`?account=...`; changing the month keeps the account's canvas session mounted.

Clicking an element opens `CanvasPaymentForm` directly on the canvas: name,
amount and payment date. Several occurrences can be selected by date in that
same inspector. Desktop uses a nonmodal side panel; mobile uses a bottom sheet.
More details reuses the existing payment editor. `AccountSwitcher`,
`MoneyElement`, `CanvasInspector`, `CanvasGridBackground` and `CanvasViewControls`
are shared by the canvases and live in the feature's top-level `components`
folder. Shared route, amount and formatting helpers live at the feature root.
Restoring loaded positions affects layout only.

Both canvases draw connections through `PlannerElementConnection` and
`ElementConnectionPath`. A static line and end arrow show direction. The
scheduled canvas also animates small arrowheads along each connection.
The Activity dot grid follows the viewport on a separate layer. Panning
translates the repeating pattern, and zooming changes its spacing. The zoom
control subscribes to the displayed percentage.

The background, drag snapping and connection
routes share the 24-pixel grid in graph coordinates. Connected cards are drawn
with their vertical midpoints on the nearest grid row. The handles stay centered
and the connections use that same row. The final segment
is straight for the fixed arrow, and moving arrowheads fade before reaching it.
The line, end arrow and moving arrowheads share
the element's palette: emerald for income, rose for expenses (including card
repayments), and sky blue for savings/transfers. These colors come from
`ELEMENT_PRESENTATION`, alongside the card and handle styles. Each canvas
projection supplies the element kind.
Arrowheads fade at each end, keeping the solid connection easy to follow. Salary
flows into the bank; outgoing expenses, savings and card payments flow toward
their elements. CSS motion paths animate without React state or layout saves. OS reduced
motion and the app's Reduce motion preference keep the direction cue visible at
an eight-second cycle instead of the normal three seconds. This
connection-specific exception overrides the global motion reset; other motion
preferences remain unchanged. Connections remain display-only.

To tweak connections, edit
`src/features/money-flow/components/element-connection-config.ts`. This one config
controls connections on both canvases, including travel time, arrow count/size/stroke, line
thickness, opacity, end-arrow size and colors. Durations are in seconds (lower is
faster), sizes use graph coordinates and opacity runs from 0 to 1. Changing the
arrow count spaces them evenly; use 0 for a solid line with only its end arrow.
Keep durations positive and arrow count a nonnegative whole number.

```ts
// Example tweaks inside ELEMENT_CONNECTION_CONFIG:
durationSeconds: 2,              // faster arrows
reducedMotionDurationSeconds: 5, // still visible with Reduce motion
arrowCount: 3,                   // three evenly spaced arrowheads
arrowSize: 10,                   // larger arrowheads
lineWidth: 2,                    // thicker connection
```

On phones, a one-finger swipe over empty space or a card pans the canvas. Tap a
card to see its transactions on the activity canvas or edit it on the scheduled canvas. Enable **Move elements** to drag cards.
Pinch zoom remains available. Desktop keeps direct card dragging and empty-space
panning. Phone cards use smaller widths and spacing, with wrapping labels and
amounts. React Flow measures their rendered sizes and updates connections when
the viewport crosses a layout breakpoint; zoom scales the whole graph.

The activity canvas fits the month’s branches on entry. Dragging still saves
card positions, and the view controls can fit the current canvas again.
The scheduled canvas uses `ElementToolbar` for income, expenses, savings, and
credit-card payments.

`CanvasElementEditor` presets the selected bank and requested payment type.
The credit-card action creates `kind: "cardPayment"`, with the bank as source,
the chosen credit account as destination and the selected statement month. One
existing card is selected automatically; with several cards, the user chooses.
If no credit account exists, `AccountEditor` creates one with a fixed credit kind
and returns its database ID through `onSaved`. The flow waits for the live account
query to supply its domain ID before mounting the payment form. The saved payment
then appears as an expense element on the paying bank's canvas.

Changing a payment type retains an eligible funding account. A purchase charged
directly to a card remains separate from the bank-to-card repayment, preventing
the same cost from being counted twice in cash allocations.

## Records behind the cash flow

Five tables describe where money moves, how it is grouped, and whether
it is expected or posted.

| Money Flow concept     | Table                     | What owns the data                                                                                                                            |
| ---------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Bank or credit account | `moneyPlannerAccounts`    | Account kind, display name and the latest manually entered balance. Both income and outgoing payments reference this account.                 |
| Bill or expense group  | `moneyActivityCategories` | Names, account scope, and parent links. A Mortgage card can link to a recurring series without storing its own amount.                        |
| Recurring rule         | `moneyPlannerSeries`      | Amount per payment, first date, frequency, and effective versions. Subscriptions use `isSubscription` and contributions use the savings kind. |
| Expected payment       | `moneyPlannerPayments`    | A dated occurrence or one-off with an optional series ID. Holds reschedules, exceptions and statement payment details.                        |
| Posted transaction     | `moneyActivityEntries`    | Actual date and amount, source or receiving account, destination where applicable, and an optional `planId` linking the occurrence it covers. |

A $750 mortgage that repeats every two weeks can produce three $750
occurrences in one month. Recording a payment links the actual entry to
one occurrence, so the forecast counts the actual and removes that
occurrence from the remaining plan. The payment picker and server both
check the bill’s schedule when a posted entry is linked to a bill card.

A purchase on a credit card adds spending. The subsequent repayment
tracks cash leaving chequing to pay the card. Spending includes the
original purchase once.

| Supporting tables                                                         | Responsibility                                                                         |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `moneyPlannerMonths`                                                      | Opening balances, confirmed carryover, closed months and payment generation revisions. |
| `moneyActivityMonths`                                                     | Category budgets, spending limits and the date through which statements were reviewed. |
| `moneyActivityImports`                                                    | Bank statement rows waiting for review and their matches to posted transactions.       |
| `moneyPlannerSettings`, `moneyPlannerLayouts`, `moneyFlowWorkspaceLeases` | Planner setup, canvas positions, and the active editing session.                       |

Four compatibility tables preserve older records and routes.
`moneyFlowDocuments` and `moneyFlowAccounts` hold the former workspace,
while `moneyActivityGroups` and `moneyActivityGroupItems` are sources
for category migration. The current planner stores new cards in
`moneyActivityCategories`.

Every row belongs to the authenticated user. Account references use stable domain
IDs so existing account links survive migration. Server mutations validate that
referenced accounts belong to the user too.

```mermaid
erDiagram
    moneyPlannerAccounts ||--o{ moneyPlannerPayments : "funds or receives"
    moneyPlannerSeries ||--o{ moneyPlannerPayments : "generates occurrences"
    moneyPlannerMonths ||--o{ moneyPlannerPayments : "reviews a month's plan"
    moneyPlannerAccounts ||--o| moneyPlannerLayouts : "has canvas positions"

    moneyPlannerSeries {
        string seriesId
        string effectiveFrom
        string effectiveTo
        string frequency
        number amountCents
    }
    moneyPlannerPayments {
        string occurrenceKey
        string originalDate
        string dueDate
        string month
        string accountId
        number revision
    }
```

These are logical relationships. A payment can be unassigned to an account or be
a one-off with no schedule. Several fields, including amounts and dates shown in
the diagram, can be null.

## Follow a month opening

The persistent provider uses
[`usePlannerState`](../../src/features/money-flow/planner/use-planner.ts) to
subscribe to `moneyPlanner.getMonth`. If the month needs initialization or
regenerated schedules, it calls `moneyPlanner.openMonth`. Pages consume the
result through `usePlanner`; changing pages does not restart that subscription.

On the first opening, one transaction creates settings and imports the existing
plan. Later openings generate only missing payments or eligible pending updates
for that month. An occurrence key identifies the original schedule/date, so
opening the same month twice cannot create two copies. A rescheduled occurrence
keeps its original key even if its due date moves into another month.

The `usePlanner` adapter passes the selected `month` to `getMonth` and displays
its non-skipped entries. It filters out carried rows returned by earlier
deployments. The current query reads scheduled records by month and keeps
historical completion records in storage. Moving a payment's scheduled date
into another month moves the same record.

## How the salary check works

The first version is a salary-allocation and cash-planning view:

```text
commitments = direct bills + card repayments + savings scheduled this month
remaining salary = salary - commitments
remaining funds = remaining salary + confirmed carry-in cash
```

Scheduled commitments count toward the allocation regardless of legacy completion status. Carry-in cash is displayed
separately and never suppresses an over-salary warning. Internal bank transfers
are excluded from the all-account commitment total. Savings are counted once as
an allocation, rather than twice as an allocation and a transfer.

The screen uses the pure calculation function in
[`totals.ts`](../../src/features/money-flow/planner/totals.ts):

```ts
const totals = plannerTotals(
  data.entries,
  data.accounts,
  month,
  data.carryInCents
);

// totals.remaining: salary after expenses and savings
// totals.available: includes confirmed carry-in; null when it is unconfirmed
// totals.unknown: amounts still unknown, rather than zero
```

Amounts are integer cents in CAD. A payment amount of `0` means an intentional
zero; a payment amount of `null` means unknown. Unknown and estimated amounts
make totals provisional. In imported **month overrides**, `null` has a different
legacy meaning: skip that month's scheduled payment.

The UI does not track **paid**, **received** or **completed** states. The former
`PaymentStatusEditor`, status-label helper, backend mutation and stored history
are retained for compatibility, but routed pages do not render completion controls.
Balances remain manual snapshots. Carry-out is manually confirmed; the review
no longer offers a calculation based on completion dates.

## Manage schedules and forecast cash

Recurring uses one schedule table. The purpose filter derives from the payment
kind and subscription flag. New versions retain the series ID, dated
occurrences, and links to posted transactions.

Monthly Plan combines posted entries with the remaining scheduled occurrences.
The posted amount and date replace the matching schedule entry in the forecast.
Compare spending and cash movement separately so that a credit card purchase and
its repayment each appear in the relevant totals.

The running balance uses the opening balance as of the first of the month.
A month review can store this for each bank account. Combined chequing uses
the sum of recorded chequing opening balances when all are available, then
falls back to the existing combined cash carry-in. Without a confirmed opening
balance, the forecast shows the expected change in cash and dated activity.

Canvas groups and items share the activity category table. Items point to a
parent and transactions store the selected category ID. Saved canvas keys
and the category totals used by reports are preserved during the transition.

## Credit cards and subscriptions share payment records

A subscription paid from a bank account is a direct cash commitment. A
subscription charged to a credit card is shown as a service cost, but is excluded
from that direct-cash total. The card repayment is the cash commitment instead.
Adding both would count the same charge twice.

A card statement is a payment with `kind: "cardPayment"`, a statement month,
statement balance, due date, planned repayment amount, source bank account and
destination credit account. There is one payment record per card/statement
month. The statement month and due/payment months can differ.

```mermaid
flowchart LR
    Statement["Credit account: November statement"]
    Payment["Shared card-payment record: scheduled in December"]
    Planner["December monthly checklist"]
    Element["Expense element on the paying bank's December canvas"]

    Statement --> Payment
    Payment --> Planner
    Payment --> Element
```

Editing the amount or scheduled date from either page updates that record.
In the Accounts table, enter the planned payment amount and choose **Save**.
Older card payments use their displayed month if a statement month was never
stored.
Account details show the selected statement month first. **Other statements**
keeps the remaining recent payments available for editing.
[`canvas-projection.ts`](../../src/features/money-flow/planner/canvas-projection.ts)
groups the bank's monthly payments into display elements. Credit repayments use
an expense element. Several occurrences of one recurring schedule share one
element, whose inspector lists the individual payments.

The source record keeps the credit meaning; the canvas type controls appearance:

```ts
const kind = income
  ? "income"
  : first.kind === "savings" || first.kind === "transfer"
    ? "account"
    : "expense"; // Includes cardPayment.
```

Yearly subscription costs appear in full on the billing date. Their monthly
equivalent is informational and is not added as another monthly payment.

## Recurrence and history

[`recurrence.ts`](../../src/features/money-flow/planner/recurrence.ts) uses calendar
dates with UTC fields, avoiding daylight-saving shifts. It supports one-off,
weekly, every-two-weeks, twice-monthly, monthly and yearly schedules.

Every-two-weeks advances by 14 days from an anchor date; it can create three
payments in one month. Twice-monthly uses two calendar-day slots. Short months
clamp dates to the last valid day; two slots remain two payments even if both
clamp to the same date. End dates are optional and inclusive.

Editing one payment updates only that record and marks it as a manual exception.
Editing a recurring schedule creates an effective-dated version. Generation
preserves paid items, manual exceptions and reviewed months. Timing changes with
unresolved custom upcoming payments require those exceptions to be resolved
first, preventing accidental duplicate obligations.

## Follow an edit from screen to server

```mermaid
sequenceDiagram
    actor User
    participant Form as Payment editor or inline amount
    participant API as plannerPayments.save
    participant DB as Convex database
    participant Views as Planner, account page and canvas

    User->>Form: Save an amount or scheduled date
    Form->>API: Payment ID, expected revision and changes
    API->>DB: Check owner, references and current revision
    alt Request came from a canvas
        API->>DB: Check active canvas session too
    end
    alt Revision is current and data is valid
        API->>DB: Update the payment and increment revision
        DB-->>Views: Live query updates
        API-->>Form: Confirm saved
    else Conflict or failure
        API-->>Form: Error; retain entered values
    end
```

Forms prevent duplicate submissions and retain values after failures. Inline
amount edits remember the revision at the start of editing. An old window cannot
silently overwrite a newer payment revision. The phone layout shows payment
cards; wider layouts show a table with inline amounts.

Canvas financial edits use the same payment mutations. Layout writes use a
separate serial `SaveQueue`, so moving a card cannot overwrite a financial record.
`usePlannerLayout` owns that queue and the latest positions. Camera gestures stay
local until one second after the last gesture; another gesture restarts the wait.
Unchanged snapshots are skipped. Moving an element saves immediately, and view
control buttons capture their final viewport. Pending camera saves are flushed
when the page becomes hidden or unmounts, while write permission is still valid.
Browser shutdown delivery is best effort.

The canvas itself does not subscribe to save progress. `CanvasLayoutStatus`
isolates queue updates and keeps normal saving quiet. `CanvasMonthPicker`
subscribes only to the failed/conflict flag, so panning does not disable or
re-render the date control. Failures retain the draft and show a retry action;
conflicts require refreshing. Both block month changes until resolved.

```mermaid
flowchart LR
    Gesture["Pan or pinch"] --> Local["Local viewport"]
    Local --> Idle["Wait 1 second after gesture"]
    Move["Move element"] --> Queue["Serial layout SaveQueue"]
    Idle --> Queue
    Queue --> Guard["Lease + revision checks"]
    Guard --> Layout["Saved layout only"]
    Queue --> Status["Small status view; date stays usable"]
```

The event wiring separates camera persistence from element edits:

```tsx
onMoveStart={persistence.cancelTimer}
onMoveEnd={(event) => {
  if (event) persistence.captureViewport();
}}
onNodeDragStop={(_, node) => persistence.moveElement(node)}
```

The 90-second canvas lease is scoped to the owner and planner bank account
and renews every 20 seconds. A normally opened second canvas is blocked;
refresh or the explicit takeover button requests
control. The button requests takeover directly, with a pending state. Server
guards reject writes from displaced canvas sessions. Ordinary planner/account
pages use record revisions and do not acquire the canvas layout lock.

## Migration from legacy workspaces

The initial import copies existing accounts and schedules with stable source
identities and preserves monthly totals, exact dates, zero/skipped overrides and
linked transfers. Incoming counterparts are not mistaken for additional salary.
Original workspace documents remain intact as recovery sources. Imported bank
balances are labelled unverified opening balances; forecast entries are not
proof that payments were made.

The scheduled canvas projects shared monthly payments. Stored original positions
are reused where the imported schedules correspond to old elements. Notes and
other original graph details remain in the preserved original workspace records.
Changing payment dates/amounts no longer writes an independent copy of finances
inside that old graph.

New bank accounts have a planner ID and can open a canvas immediately.
Existing account aliases still resolve to saved layouts and share the same
lease across client versions. The first month open after deployment copies
the legacy Activity anchor and scheduled-canvas default into planner settings.
This keeps old and new windows on the same Activity lease and lets the planner
stop reading legacy account metadata on routine opens.

After the compatible schema is deployed, run the internal Convex function
`plannerActivity:migrateCategories` with the owner's user ID until it returns
`done: true`. It copies old canvas nodes with their original display keys,
links transactions to the new category rows in batches, and records progress
for retries. Review the resulting groups and transaction links before retiring
the legacy tables. The active canvas reads one category tree for completed owners.

## Where to change things

Feature paths below are relative to `src/features/money-flow/planner/`.

| Change                                   | Start here                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Monthly composition and filters          | `components/monthly-planner-page.tsx`                                                                               |
| Shared page navigation                   | `components/money-navigation.tsx`, `planner-shell.tsx`, `planner-canvas-page.tsx`                                   |
| Shared budget summary                    | `components/monthly-budget-summary.tsx`, `monthly-salary-summary.tsx`, `canvas-budget-summary.tsx`, `totals.ts`     |
| Month loading/navigation                 | `use-planner.ts`, `use-planner-month.ts`, `convex/moneyPlanner.ts`                                                  |
| Payment fields and scheduled amounts     | `components/payment-editor.tsx`, `payment-fields.tsx`, `payment-list.tsx`                                           |
| Recurring schedules                      | `recurrence.ts`, `components/schedule-editor.tsx`, `convex/plannerSchedules.ts`                                     |
| Recurring payment and subscription pages | `components/schedule-collection-page.tsx`, `subscriptions-page.tsx`                                                 |
| Accounts and statements                  | `components/accounts-page.tsx`, `account-details-page.tsx`, `account-editor.tsx`, `convex/plannerAccounts.ts`       |
| Carryover/review                         | `components/month-review-editor.tsx`, `convex/moneyPlanner.ts`                                                      |
| Canvas elements and layout               | `canvas-projection.ts`, `components/planner-canvas.tsx`, `planner-element-inspector.tsx`, `convex/plannerCanvas.ts` |
| Camera persistence and save feedback     | `use-planner-layout.ts`, `components/canvas-layout-status.tsx`                                                      |
| Optional year view                       | `components/year-view.tsx`, `convex/plannerYear.ts`                                                                 |
| Schema, validation and migration         | `convex/plannerSchema.ts`, `convex/lib/planner.ts`, `convex/lib/plannerMigration.ts`                                |

Shared buttons, sheets and date pickers live in `src/components/ui/`. Convex
tooling generates the backend API types.

The backend is the configured Personal Dashboard Convex deployment, shared by
localhost and hosting. The personal-site database is separate. There is no bank
synchronization or individual credit-card purchase ledger in this version.

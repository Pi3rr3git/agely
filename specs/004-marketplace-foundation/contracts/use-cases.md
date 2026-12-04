# Contract: Use Cases

Functions in `src/product/usecases/`. Each takes the ports and the acting account id, and returns
a result or a typed error. Screens call these and nothing else. "Explicit" means the function is
called only from a button the person pressed; no agent output and no effect calls it.

| Use case | Who may call it | What it does | Refuses when |
| --- | --- | --- | --- |
| `requestSignInCode(email)` | anyone | Asks the sign-in service for a code | not an email address |
| `signIn(email, code)` | anyone | Confirms the code and creates the account record the first time, with no role yet | wrong, expired or used code |
| `signOut()` | the account | Ends the session | |
| `chooseRole(role)` *explicit* | the account | Adds `expert` or `buyer` if missing and makes it active | |
| `setName(name)` | the account | Stores what the person asks to be called (R13) | empty after trimming |
| `saveProfileDraft(draft)` | the profile's owner | Stores an agent draft or an edit as `draft` or keeps `published` | not signed in; not the owner |
| `confirmSkillPriority(orderedSkillIds)` *explicit* | the profile's owner | Stores a complete 1-based ranking for the current skills | not signed in; no profile; missing, duplicate or unknown skill IDs |
| `publishProfile()` *explicit* | the owner | `draft → published` | not signed in; no profile |
| `unpublishProfile()` *explicit* | the owner | `published → draft` | |
| `confirmPrice(range)` *explicit* | the owner | Stores the range and sets `priceConfirmed` | range invalid per `validateRange` |
| `saveBriefDraft(draft)` | the brief's buyer | Stores as `draft` | not the buyer |
| `confirmBrief(id)` *explicit* | the buyer | `draft → confirmed` | regulated advice per `advice.ts`; invalid budget or units |
| `runMatch(briefId)` | the buyer | Computes with `matchBrief` over matchable profiles and stores the result | brief not confirmed |
| `sendProposal(briefId, units, price, startsAt)` *explicit* | the buyer | Creates a `waiting` proposal | match missing or stale; price outside the shared range; time in the past |
| `withdrawProposal(id)` *explicit* | the buyer | `waiting → withdrawn` | not waiting |
| `acceptProposal(id)` *explicit* | the proposal's expert | Holds the payment, then creates the session and its meeting link, then marks overlapping waiting proposals `unavailable`, in one transaction | not waiting; price no longer inside the shared range; hold failed (session is not created) |
| `declineProposal(id)` *explicit* | the proposal's expert | `waiting → declined` | not waiting |
| `cancelSession(id)` *explicit* | its buyer or its expert | `confirmed → cancelled`, lifts the hold | already started |
| `markSessionHeld(id)` *explicit* | its expert | `confirmed → held`, releases the payment | before the session's end |
| `listMySessions()`, `earnings()` | the account | Only sessions and payments the account is part of | |
| `deleteAccount()` *explicit* | the account | Removes the account and its data as the data model describes, then calls `AuthPort.forget` (R17) | a confirmed session has not finished |

## Rules every use case follows

- An account id that is not signed in gets `not-signed-in`. An account acting on something that
  is not theirs gets `not-yours`, and learns nothing about the thing (not even that it exists).
- `acceptProposal` called twice produces one session and one payment.
- No use case that changes `published`, `priceConfirmed`, `confirmed`, a proposal's state or a
  session's state is reachable from `AgentPort` output without a person's action.
- Errors are values with a code; the sentence shown to the person comes from `copy.ts`.

## Routes

Hash routes under `#/app`, resolved by the table in `src/product/routes.ts` (R15). A route a
person may not open redirects to their role's home. Built so far: `#/app` only; the first four
use cases above are implemented in `src/product/usecases/account.ts`.

| Route | Who | Screen |
| --- | --- | --- |
| `#/app` | anyone | Sign in, with the try-out notice (FR-027) and service status |
| `#/app/home` | signed in | Role home: what to do next |
| `#/app/expert/interview`, `/profile`, `/skill-priority`, `/price` | expert | Story 1 |
| `#/app/expert/inbox`, `/earnings` | expert | Stories 3 and 4 |
| `#/app/buyer/brief`, `/match`, `/proposal` | buyer | Stories 2 and 3 |
| `#/app/session/:id` | its buyer or expert | Story 3 |
| `#/app/account` | signed in | Roles, sign out, delete, service status |

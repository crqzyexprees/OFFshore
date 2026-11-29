# Personal Spending

Tracks one person's spending across their credit cards and bank accounts, built from the bank Statements they import, so they can see their Spending by Category.

## Language

### Sources

**Account**:
A credit card or bank account whose Statements the user imports. A debit card is not an Account; its Transactions belong to the bank Account it draws from.
_Avoid_: Card (a credit card is one kind of Account)

**Statement**:
One document from a bank listing an Account's Transactions for a billing period, as printed on the Statement. A Statement is identified by its Account and billing period; importing the same period again replaces it.
_Avoid_: Bill, PDF, file

**Scan**:
A Statement as an image: a photo, or a PDF with no text in it. Text recognition on this computer reads it, and the text is then read like any PDF Statement.
_Avoid_: OCR, picture

**Gap**:
Days between two of an Account's Statements that no Statement covers: the next Statement doesn't start the day after the previous one ends.
_Avoid_: Missing month, hole

**Overlap**:
Days that two of an Account's Statements both cover, though their billing periods differ. Transactions on those days may be counted twice until one Statement is deleted or corrected.
_Avoid_: Duplicate, conflict

**Export**:
A CSV, OFX or QFX file a bank offers for download in place of a PDF Statement. Importing one creates a Statement like a PDF does; an OFX/QFX file names its Account and billing period, but a CSV usually names neither, so the user gives them.
_Avoid_: Download, CSV statement

### Money movement

**Transaction**:
One line on a Statement: the date it happened (not the date it posted), a description, and an amount of money leaving or entering an Account. Every Transaction is exactly one of: Purchase, Refund, Transfer, Income, Withdrawal, Reward.
_Avoid_: Charge, entry

**Purchase**:
Money spent with a merchant, including any cash taken at checkout; it counts as Spending in its Category.
_Avoid_: Debit, charge, expense

**Refund**:
Money returned to an Account that reverses an earlier Purchase; it reduces Spending in its Category.
_Avoid_: Credit, return

**Transfer**:
Money moving between the user and another person, or between two of the user's own Accounts. Not Spending. Every Transfer is either an Internal Transfer or a Peer Transfer.
_Avoid_: Payment, card payment, Zelle

**Internal Transfer**:
A Transfer between two Accounts the user tracks, such as paying off a credit card from a bank Account. Card payments are always Internal Transfers, even when the other Account isn't tracked.
_Avoid_: Card payment, self-transfer

**Peer Transfer**:
A Transfer to or from another person, or to an Account the user doesn't track.
_Avoid_: P2P, Zelle, Venmo

**Income**:
Money paid to the user by an employer, bank, or government, such as salary, interest, or a tax refund. Not Spending.
_Avoid_: Deposit, credit

**Reward**:
Cash back or another reward the card issuer credits to a credit card Account. Not Spending and not Income.
_Avoid_: Cash back, rewards redemption, statement credit

**Withdrawal**:
Cash taken out of an Account at an ATM. Not Spending; shown as its own total. What the cash buys is recorded as Cash Purchases.
_Avoid_: ATM/Cash, cash advance

**Cash Purchase**:
Money the user spent that appears on no Statement, such as cash at a market, entered by hand with a date, description, Category and amount. It counts as Spending in its Category, like a Purchase.
_Avoid_: Manual expense, manual transaction, cash expense

**Spending**:
Purchases and Cash Purchases minus Refunds, per Category, grouped by the calendar month of each one's date, plus the user's Share of Shared Expenses others paid; a Linked Purchase counts as the user's Share. It can be negative when Refunds exceed Purchases.
_Avoid_: Expenses, outflow, total

### Categorisation

**Category**:
The spending class a Purchase or Refund belongs to, such as Groceries or Dining. Categories come from one fixed, curated list.
_Avoid_: Tag, label, type

**Override**:
A kind or Category the user assigns to one Transaction by hand. It affects that Transaction only and always wins over a Merchant rule or prediction.
_Avoid_: Correction, manual category, edit

**Review**:
Checking a Statement before it's saved: each line's kind and Category can be changed, and a misread line left out. A change becomes an Override only where it differs from what import chose, so later predictions can still improve the rest.
_Avoid_: Preview (that's what the user reviews), confirmation

**Merchant rule**:
A user-defined rule that assigns a kind, a Category, or both to every Transaction whose description matches it, past and future, except Overridden ones.
_Avoid_: Auto-categorisation, alias

### Sharing

**Person**:
Someone the user splits costs with. People are kept on this device only; they never sign in.
_Avoid_: Contact, friend, user

**Group**:
A named set of People the user often splits with, such as housemates. A Splitwise group imports as one.
_Avoid_: Team, circle

**Shared Expense**:
One cost split between the user and one or more People, paid by the user or by one Person. It records the total, who paid, and each Share.
_Avoid_: Split, bill, Splitwise expense

**Share**:
The part of a Shared Expense that one person is responsible for. The user's Share is what counts as Spending (docs/adr/0007).
_Avoid_: Portion, cut, amount owed

**Link**:
The connection between a Shared Expense the user paid and the Purchase that paid for it. Once linked, that Purchase counts as the user's Share.
_Avoid_: Match, reconciliation

**Unlinked**:
A Shared Expense the user paid that is neither Linked nor Paid outside, so none of it is Spending yet.
_Avoid_: Not counted, pending, unmatched

**Paid outside**:
A Shared Expense the user paid with cash or an Account they don't track. The user's Share counts as Spending without a Link. A Shared Expense is never both Linked and Paid outside.
_Avoid_: Standalone, cash expense, off-book

**Settlement**:
Money paid between the user and a Person toward their Balance, all of it or part. It changes the Balance, never Spending.
_Avoid_: Payment, settle-up, repayment

**Balance**:
What one Person owes the user (positive) or the user owes them (negative), from all Shared Expenses and Settlements between them.
_Avoid_: Debt, IOU, net

### Planning

**Budget**:
The most a user means to spend in a Category each month, compared with that month's Spending. A Budget applies from the month it is set until it is changed or removed; changing it never changes earlier months. A Category is over budget when its Spending exceeds its Budget.
_Avoid_: Limit, plan, target

### Keeping data

**Backup**:
A copy of all the user's data that can be restored to replace what's there, optionally encrypted with a password.
_Avoid_: Export, snapshot, save

**Spreadsheet copy**:
All the user's data as readable spreadsheets, for looking at or for other tools. Unlike a Backup it can't be restored.
_Avoid_: Export (that's a bank's file), report, dump

**App lock**:
An optional password SplitLens asks for when it starts, or after Lock now. It keeps others using the computer out of the app; it doesn't encrypt the data, and it's kept apart from the database, so restoring a Backup doesn't change it.
_Avoid_: Encryption, login, account password

**Monthly report**:
One month's Spending, Budgets and Balances, with everything that counted as Spending, as a PDF to read or print, or as a CSV. Unlike a Spreadsheet copy it covers one month.
_Avoid_: Export, summary, statement

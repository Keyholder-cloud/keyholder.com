# Spec: Tenant portal, repair requests and online rent

Status: **agreed, not built yet**. Build only when the owner asks.
Payment provider: **VoPay** (contacted, waiting for a reply). Zūm Rails is the alternative that also does both
Interac requests and automatic withdrawals.

Why: these are the three things TenantCloud has that Keyholder does not. Built the Canadian way, they close
the gap (see "Keyholder vs TenantCloud" at the end).

Build order: **1 + 2 together** (they share the tenant sign-in, no money or regulation involved), then **3**
once the provider has approved Keyholder.

---

## 1. Tenant portal

### Access
- **Free for tenants**, included in every landlord plan.
- **No password.** The tenant types their email and gets a sign-in link (the same private-link approach as
  lease signing and inspection reports today).
- **Each person on a shared lease** has their own sign-in and sees the same tenancy.
- **Rented by the room:** each roommate sees only their own room's tenancy.
- **Former tenants:** read-only access for **12 months after the lease ends**, then their sign-in stops
  working. The landlord's records are kept as today.

### What a tenant sees
- **Balance:** "Paid up" or what is owing, and the next due date.
- **Payments and receipts:** every payment, each receipt as a PDF to download.
- **Documents:** the signed lease, inspection reports, notices served to them (only those served by email
  where they agreed to email service; others as the landlord recorded them).
- **Repair requests** and where each one stands.
- **Tenant insurance:** upload proof (photo or PDF) with the expiry date.
- **How rent is paid** (section 3) and the option to change it.

### What a tenant can do
- Send **repair requests** (section 2). There is **no general messaging**.
- Upload **proof of tenant insurance**.
- **Choose or change how they pay rent** (section 3).
- They **cannot** change their own contact details: **only the landlord** can.

### Emails to tenants
- A new receipt; a notice served; a repair request update; an Interac request or an upcoming withdrawal;
  insurance expiring in 30 days.

### Landlord side
- Each tenant row shows whether they use the portal (invited / signed in) and an **Invite to portal** action.
- Insurance on file with its expiry; the landlord and tenant get a reminder **30 days before it expires**.

---

## 2. Repair requests and trusted contractors

### The tenant's request
- What is wrong, which room or area, **photos**, how urgent, **permission to enter** if they are not home,
  and when they are usually available.
- **Emergencies** (gas smell, flooding, no heat in winter, no power): a clear message to call 911 or the
  utility and the landlord right away, before or instead of the form.

### The landlord's flow
1. **New:** appears as "Your next step" on Home. Urgent requests go to the top and also **email the landlord**.
2. **Scheduled:** pick a contractor from the list and a date. Keyholder **emails the contractor** the job
   (address, description, photos, the tenant's availability). It offers to send the **24-hour notice of
   entry** to everyone in the unit (the existing visit notice).
3. **Done:** add the cost and a photo of the invoice. It becomes an **expense**, marked **repair or
   upgrade**, so it flows into the T776 or depreciation (CCA). The tenant is told it is done.
4. **Declined**, with a reason, when it is not the landlord's responsibility.

Every request keeps a **dated record**: reported → responded → notice given → fixed → invoice. This is the
landlord's evidence if a maintenance dispute reaches the tribunal.

### Trusted contractors
- Name, company, trade, email, phone, notes.
- **Contact by email only** for now (no texts, no contractor sign-in).

---

## 3. Online rent payments (the tenant chooses)

### Options in the portal
- **A. Interac e-Transfer request:** Keyholder sends a money request **3 days before rent is due**; the tenant
  approves it in their banking app. Completed e-Transfers cannot be reversed.
- **B. Automatic withdrawal (pre-authorized debit):** the tenant authorizes it once online and confirms their
  bank account; rent comes out on the due date.
- **Paying the old way** stays available (e-Transfer to the landlord, cheque, cash): automatic payment can
  never be required (Ontario RTA s. 108).
- **No credit cards.**

### Changing method
- The tenant can switch **anytime** in the portal. It takes effect from the next rent if made before a cut-off
  (a few business days before the due date; confirm with the provider).

### Shared leases
- **One person on the lease pays the whole rent.** Their name shows in the portal; the others see the
  payments and receipts.

### Automatic withdrawal rules (Payments Canada)
- A signed authorization, kept on file.
- Notice before each withdrawal (usually 10 days, unless the tenant waives it).
- The tenant can cancel with notice, and can dispute a withdrawal they did not authorize.

### Money flow
- Money goes **straight from the tenant to the landlord's bank account**, never through Keyholder's own
  account (so Keyholder is not a money services business under FINTRAC). Confirm with VoPay.
- Landlord setup: a one-time identity check with the provider, and the bank account where rent lands.

### What happens automatically
- Payment clears → rent marked **paid**, **receipt sent**, ledger updated.
- Payment bounces → rent shows **unpaid** again, both are told, and Keyholder **offers the NSF charge**:
  Ontario allows a **$20 admin fee plus the bank's charges**. The landlord confirms; it appears on the
  tenant's balance. Other provinces follow their own rules (off where none apply).
- The **payout also appears on the landlord's bank statement**: Keyholder must recognize it as the same
  rent and **never count it twice**.

### Questions for VoPay
- Fees per Interac request and per withdrawal; the bounced-payment fee.
- Does money go **directly to each landlord's bank**, without passing through Keyholder?
- How landlords are verified, and how long approval takes.
- Notifications (webhooks) for paid, failed, cancelled; a test environment.
- Cut-off times for withdrawals and for changing method.

---

## Keyholder vs TenantCloud (for the website and sales)

TenantCloud is a US property-management tool that works in Canada; Keyholder is built for Canadian landlords.

1. **Canadian law built in:** fills in the official tribunal forms (Ontario N1, N4, N5, N11, N12; B.C. forms;
   Ontario's standard lease 2229E) and applies the rules (guideline, notice periods, earliest dates).
2. **Taxes done the CRA way:** T776 line numbers, depreciation (CCA), upgrades kept apart from repairs,
   mortgage interest separated from principal, a year-end checklist.
3. **Canadian banking:** Interac e-Transfers matched from bank statements (most formats, including PDF);
   rent receipts in one tap.
4. **Simpler:** plain words, one next step on Home, a setup progress circle, search.
5. **Better screening for shared rentals:** ID, credit score, 3 months of pay stubs; each co-applicant sends
   their own documents by private link; no questions the Ontario Human Rights Code forbids.
6. **Records that hold up at the tribunal:** inspections with photos and a two-week dispute window, leases
   signed online, dated notices.
7. **Privacy:** applicants' documents seen only by the landlord, kept apart, deleted on schedule.
8. **Expense tracking around the tax return:** photo of a bill read on the device, costs you may be missing,
   the rental share of a home you live in.

After this spec is built, Keyholder also covers TenantCloud's main strengths (tenant portal, repair
requests, online rent), done the Canadian way.

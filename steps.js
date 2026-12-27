// Closing checklist. "once" steps are done one time; the rest repeat for every home you pursue.
window.STEPS = [
  { group: 'Before you offer', once: true, items: [
    ['budget', 'Set your cash budget', 'You', '$0', 'Covers down payment, closing and make-ready. Keep 6 months of payments in reserve on top.'],
    ['preapproval', 'Get pre-approved for an investor loan (25% down)', '2-3 local lenders or a mortgage broker', '$0-$500', 'Sellers take offers with a pre-approval letter seriously. It also gives you your real rate for the Assumptions page.'],
    ['bridge', 'Line up hard money or a HELOC for fixer deals', 'Hard-money lender, or a HELOC on property you own', '1-3 pts + 10-12%, short term', 'Bank-owned homes needing repairs often want cash. Buy and fix, then refinance into a 30-year loan.'],
    ['agent', "Hire a buyer's agent who works with investors", 'Local agent; ask who pays their commission', 'Often $0 to you', 'Gets you rent rolls, days on market and price history, and writes the below-ask offers.'],
    ['insurance', 'Get 2 landlord insurance (DP-3) quotes', 'Independent insurance agent', '$0', 'Insurance is still a placeholder in the model. A big miss here can flip cash flow negative.'],
    ['llc', 'Form an LLC (optional, can do later)', 'Texas SOS online, or a CPA', 'About $300', 'Keeps the rental separate from your other finances. Ask a CPA about timing and loan type.'],
  ] },
  { group: 'Writing the offer', items: [
    ['model', 'Run the exact listing through the calculator', 'You', '$0', 'Offer only at or below the most-you-can-pay price.'],
    ['offer', 'Offer with inspection and financing contingencies', 'Your agent (TREC contract)', 'Earnest money about 1% of price', 'Gives you an exit if inspection or appraisal surprises you. Typical option period in Texas is 7-10 days.'],
    ['rentroll', 'Multifamily: get the rent roll, leases, deposits and 12-month expenses', 'Seller, through the agents', '$0', "Don't commit on estimated rents. Verify what each unit pays today."],
  ] },
  { group: 'During the option period', items: [
    ['inspect', 'Professional inspection (add foundation and sewer scope for pre-1960 homes)', 'Licensed Texas inspector', '$400-$800', 'Older homes are where hidden costs live.'],
    ['contractor', 'Get a contractor bid for repairs', '1-2 local contractors', '$0', 'Replace the make-ready guess with a real number, then check the deal again.'],
    ['comps', 'Confirm rent with 3 local comps or a property manager', 'Zillow, Rentometer, a local manager', '$0', 'Rent is the biggest driver. If it comes in lower, renegotiate or walk.'],
    ['section8', 'Check Section 8 rules if you want voucher tenants', 'BVCOG Housing, 979-595-2800', '$0', 'Units must pass inspection before payments start.'],
  ] },
  { group: 'If you rent through Section 8', items: [
    ['s8rent', 'Ask BVCOG what rent it would approve for this address', 'BVCOG Housing, 979-595-2800', '$0', 'Enter it on the home as its Section 8 rent. It replaces the estimate.'],
    ['s8comps', 'Save 3 rents from similar homes without vouchers', 'Zillow, a local manager', '$0', "BVCOG won't approve more than similar homes rent for."],
    ['s8check', 'Walk the house with the inspection checklist', 'You, or your inspector', '$0', 'Fix what fails before you ask for the inspection. No payments start until it passes.'],
    ['s8contract', 'Pass inspection, then sign the lease and payment contract', 'You, the tenant and BVCOG', '$0', "Don't let the tenant move in on voucher rent before both are signed."],
  ] },
  { group: 'To close', items: [
    ['appraisal', 'Appraisal', 'Your lender orders it', '$500-$900, more for 2-4 units', 'If it comes in low, use it to push the price down.'],
    ['title', 'Title, survey, final walkthrough, wire closing funds', 'Title company', 'Part of closing costs', 'Confirm wiring instructions by phone. Wire fraud is common at closing.'],
  ] },
  { group: 'After closing', items: [
    ['setup', 'Set up a bank account, rent collection app and lease template', 'You', '$0-$20/mo', "You're self-managing, so automate rent and maintenance requests from day one."],
  ] },
];

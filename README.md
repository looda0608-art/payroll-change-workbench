# Payroll Change & Retro-Pay Workbench (2026)

Free, browser-local payroll arithmetic for US small-business payroll: enter the pay period and the roster once, add every mid-period hire, raise, termination, unpaid leave and one-time item, and get each employee's prorated regular pay, retroactive pay for a raise that took effect in a period payroll already ran, the Social Security taxable portion against the 2026/2027 wage base, and a supplemental withholding reference — then a payroll import CSV and printable pay change notices. No sign-up, no server.

Live: https://loodatools.com/payroll-change-workbench/

## Files

- `index.html` — page, SEO meta, FAQ JSON-LD, GA4 (`G-T49T0RE5WC`), two `.ad-slot` placeholders (hidden until AdSense approval)
- `engine.js` — pure calculation engine (browser, QuickJS, Node)
- `app.js` — roster/editor UI, CSV export, print notices, localStorage save/restore
- `style.css` — dark theme, responsive table→card layout at 640px, print stylesheet that prints notices only
- `og.png` — 1200×675 social card
- `robots.txt`, `sitemap.xml`, `404.html`

## Tests

Run from `work/payroll-change-workbench/`:

```
python3 run_tests_quickjs.py      # engine unit tests (QuickJS, no Node needed)
python3 tests/crosscheck.py       # independent Python day-by-day recomputation, 255 states
python3 tests/verify_browser.py   # Playwright desktop 1440×900 + mobile 390×844, 74 checks
python3 tests/make_og.py          # regenerate og.png
```

## What it calculates

| Item | Rule used |
|---|---|
| Proration methods | working days in the pay period · calendar days in the period · fixed daily rate annual ÷ 260 |
| Mid-period salary change | the period is split at the effective date; each segment is paid on its own days with the same denominator |
| Retro pay | for every completed period from the effective date, prorated pay at the new rate minus pay at the old rate, summed per period |
| Hire / termination | hire removes the days before it; the termination date is the last paid day |
| Unpaid leave | whole unpaid days come off the numerator (29 CFR 541.602 allows whole-day deductions for exempt staff in defined cases) |
| Social Security | 6.2% on the part of this period's gross that stays under $184,500 (2026) / $192,300 (2027), using each employee's year-to-date gross |
| Medicare | 1.45% on all wages + 0.9% additional over $200,000 year-to-date |
| Supplemental wages | retro and one-time items: 22% flat reference, 37% on the part above $1,000,000 of supplemental wages in the year |

Deliberately not modelled: state final-pay timing, unused PTO payout, regular federal income tax withholding (Pub 15-T), state and local tax, multi-state allocation, garnishments, benefit deductions, FLSA overtime, prior-year retro corrections.

## Sources

IRS Publication 15 §7 (supplemental wages, retroactive pay increases, 22% / 37% over $1M); 26 CFR §31.3402(g)-1; 29 CFR §541.602 (salary basis, (b)(6) initial/terminal week, (b)(7) FMLA, (c) daily equivalent); SSA contribution and benefit base ($184,500 for 2026, $192,300 for 2027); FLSA §6/§7 payday rule.

Not payroll, tax or legal advice.

## Related

| Tool | Live | Why it pairs |
|---|---|---|
| W-2 vs 1099 True Cost of a Hire | https://loodatools.com/w2-vs-1099-cost/ | the employer cost side of the same hire |
| RSU / NSO / ESPP withholding gap | https://loodatools.com/rsu-withholding-gap/ | equity income that lands in the same payroll |
| Schedule 1-A + W-4 Step 4(b) | https://loodatools.com/schedule-1a-w4/ | what the employee's W-4 does to withholding |
| DOL Worker Classification Checker | https://loodatools.com/dol-worker-classification/ | employee vs contractor before payroll starts |
| Invoice generator + tax reserve | https://loodatools.com/invoice-tax-reserve/ | the self-employed equivalent of a payroll run |

## Keywords

payroll change workbench, retroactive pay calculator, mid period proration, salary proration calculator 2026, retro pay 22% supplemental wages, payroll import CSV generator, pay change notice template, prorated salary working days vs calendar days, Social Security wage base $184,500, semi-monthly proration, unpaid leave deduction exempt employee, multi-employee payroll changes

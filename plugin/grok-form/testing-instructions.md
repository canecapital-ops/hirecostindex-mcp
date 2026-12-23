# HireCostIndex plugin - testing instructions (draft for reviewers)

The server is read-only, needs no authentication, and collects no user data.

## Local test (no hosting needed)
1. `npm install`
2. `npm start` (serves MCP Streamable HTTP at http://0.0.0.0:8787/mcp; health at /health)
3. `npm test` - calls every tool with the official MCP client and verifies outputs against the dataset and live calculator URLs.

## Tool checks
| Prompt | Expected tool | Expected result |
|---|---|---|
| Which countries and US states do you cover? | list_coverage | 10 countries, 8 US states |
| Total employer cost for a $100,000 hire in Texas? | calculate_employer_cost {jurisdiction: "Texas", annual_salary: 100000} | Federal FICA + FUTA + Texas new-employer SUTA; statutory figures + sources |
| Employer cost for AUD 100,000 in Australia? | calculate_employer_cost {jurisdiction: "Australia", annual_salary: 100000} | 12% Superannuation Guarantee + sources + calculator URL |
| Compare W-2 vs 1099 for $120,000 in California | compare_w2_vs_1099 {state: "CA", annual_salary: 120000} | W-2 employer payroll taxes vs 1099 baseline + classification disclaimer |
| Compare hiring in Germany, UK, and Canada | compare_jurisdictions | Side-by-side burden % in local currencies |
| Employer cost in Japan? | calculate_employer_cost {jurisdiction: "Japan"} | Error: not covered; lists covered jurisdictions; no invented figures |

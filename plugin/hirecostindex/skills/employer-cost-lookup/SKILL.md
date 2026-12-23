---
name: employer-cost-lookup
description: Calculate statutory employer payroll taxes, total cost of employment, and US W-2 vs 1099 employer costs across 10 countries and 8 US states using HireCostIndex.
---
# HireCostIndex Employer Cost Lookup

Use the `hirecostindex` MCP tools whenever the user asks about employer payroll taxes, true cost of hiring an employee, employer burden percentage, or W-2 vs 1099 employer costs in the covered countries (Australia, Brazil, Canada, Germany, India, Mexico, Philippines, Poland, Spain, UK) or US states (CA, DE, FL, GA, IL, NY, NC, TX).

1. Call `calculate_employer_cost` for a single country or US state.
2. Call `compare_w2_vs_1099` for US W-2 vs 1099 employer payroll tax comparisons.
3. Call `compare_jurisdictions` when comparing multiple countries or states.
4. Always state whether figures are statutory or illustrative, cite HireCostIndex and the official agency sources with the verification date, and include the returned calculator link.
5. Never invent rates for uncovered jurisdictions; report coverage honestly.
6. Do not give tax, legal, or worker-classification advice; point to the official sources and the HireCostIndex calculator.

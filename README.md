# HireCostIndex MCP Server

Read-only [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) server over Streamable HTTP (`/mcp`, no authentication) for **HireCostIndex** ([hirecostindex.com](https://hirecostindex.com)), operated by Cane Capital LLC.

## Coverage
- **10 countries**: Australia, Brazil, Canada, Germany, India, Mexico, Philippines, Poland, Spain, United Kingdom
- **8 US states** (plus US Federal FICA & FUTA): California, Delaware, Florida, Georgia, Illinois, New York, North Carolina, Texas

## Tools (all read-only)
- `list_coverage` — covered countries, US states, currencies, effective periods, and calculator URLs
- `calculate_employer_cost` — itemized statutory employer payroll contributions, mandatory extras, and burden %
- `compare_w2_vs_1099` — US W-2 employer payroll tax cost vs. 1099 same-gross baseline
- `compare_jurisdictions` — side-by-side statutory employer burden comparison across 2–6 jurisdictions
- `get_calculator_url` — UTM-tagged link to the matching live calculator on hirecostindex.com

## Quickstart
```bash
npm install
npm start        # http://0.0.0.0:8787/mcp (override with HOST, PORT)
npm test         # runs automated verification against dataset & live URLs
```

## License
MIT (code). Dataset is free to cite with attribution to HireCostIndex and a link to https://hirecostindex.com/data/.

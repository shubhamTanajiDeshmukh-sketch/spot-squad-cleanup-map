# SpotLess remaining development

- [ ] Stage 3: email/Google signup, recovery, private profiles, protected roles; real-account testing.
- [ ] Stage 4: camera-only reports, GPS, photo storage, tracking.
- [ ] Stage 5: real map, four status colors, nearby matching, alerts, atomic task claiming.
- [ ] Stage 6: assignment → accepted → in progress → proof pending; collision protection.
- [ ] Stage 7: private before/after photos, GPS/time checks, image duplicate checks, admin verification before resolution.
- [ ] Stage 8: atomic duplicate-safe credits, monthly/all-time leaderboard, badges and history.
- [ ] Stage 9: real citizen/volunteer/admin screens, report management and assignment.
- [ ] Stage 10: notifications, measured waste and participation statistics, security/role/workflow/responsiveness tests.
- [ ] Remove all operational demo data, verify build/runtime, finish technical notes and commit.
- [ ] External verification: real device camera/GPS and real Google/mail confirmation require user-side testing.
- [ ] Initial admin: account to authorize must be identified; do not grant an arbitrary real user.

## Working assumptions
- Admin review is required for every cleanup. GPS and timestamps alone cannot prove garbage was removed.
- Exact report coordinates and photos remain private. Public EcoMap exposes only rounded locations and category/status, never reporter details.
- Initial reward defaults: 50 credits per verified cleanup; 10 credits for a report subsequently verified cleaned.
- Waste weights are volunteer-reported, admin reviewed; no invented CO2 impact without documented factors.

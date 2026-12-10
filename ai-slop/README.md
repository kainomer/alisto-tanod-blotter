# ai-slop/ (DO NOT DEPLOY)

This folder keeps the **unreviewed AI version** of one feature (filing a blotter entry)
and the main screen, exactly as an AI tool produced them from one short prompt.
It exists only for the "AI Slop vs. engineered" comparison required in section 8 of the
ELEC3 guide. It is **not** imported by `src/`, has no route in the real app, and must
never be deployed.

Prompt used (single prompt, accepted as is):

> make a barangay tanod blotter system in node express sqlite with a nice dashboard and a form to add incidents

Run it locally (port 3001) to take screenshots:

```bash
node ai-slop/server.js
```

Run the same feature tests against both versions:

```bash
npm run test:slop
```

The engineered version passes every check. The slop version fails most of them
(see `docs/slop-test-results.txt` and the Compare page at `/compare`).

What is wrong here, on purpose (do not copy):

- Secrets hard-coded in the code (`ADMIN_PASSWORD`, `SECRET`)
- Passwords stored as plain text
- SQL built with string concatenation (SQL injection in search)
- No login check on any endpoint, anyone can delete records
- No input validation: empty titles, future dates and missing complainants are saved
- Always answers 200, even for errors and missing records
- Leaks stack traces to the browser
- UI: purple gradient hero, fake numbers, buttons that do nothing, no loading or error
  states, poor contrast, breaks on phones

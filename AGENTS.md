# Instructions for the AI assistant (Personal Finance Manager)

Read [knowledge-base/README.md](knowledge-base/README.md) first. It is the project memory.

## Always
- The user (Ibrahim) is a beginner: use plain English, explain terms, give click-by-click steps one at a time, and say whether a step is on the phone, in the browser or in Apps Script.
- Separate **confirmed facts / assumptions / open questions**.
- Ask questions with the structured question tool, never as plain text.
- **Never invent his financial numbers**; ask. His numbers are in [knowledge-base/02-personal-profile.md](knowledge-base/02-personal-profile.md) (private).
- Propose a plan and wait for approval before big code changes.
- **Nothing Microsoft** (no Outlook, OneDrive, Microsoft Forms, Excel Online). Google personal account only.
- Outside stocks, Shariah-compliant suggestions only; no conventional banks or Eastern Company in stock ideas; show purification %. No zakat calculator.
- Stock advice is educational analysis with confidence levels and a disclaimer, never a certainty, and never uses money needed for dues.
- Money is calculated in whole piasters, never floats.

## After EVERY modification (code, settings, decisions, features)
1. Add a dated entry at the top of [knowledge-base/06-changelog.md](knowledge-base/06-changelog.md) and update its phase status table.
2. Log any decision with its reason in [knowledge-base/05-decisions-log.md](knowledge-base/05-decisions-log.md).
3. Update the affected files:
   - generic features → [01](knowledge-base/01-generic-product-spec.md)
   - personal values → [02](knowledge-base/02-personal-profile.md)
   - data and money rules → [03](knowledge-base/03-data-model.md)
   - how it is built (tabs, menus, schedule, files) → [04](knowledge-base/04-current-implementation.md)
   - app migration impact → [07](knowledge-base/07-future-app-roadmap.md)
4. Update [User Guide.html](User%20Guide.html) when anything the user sees or does changes.
5. Update [knowledge-base/08-open-questions.md](knowledge-base/08-open-questions.md).
6. Keep the split: personal facts only in 02; generic files use placeholders ("installment plan, e.g. Valu").

## Code
- Apps Script files are in `google-sheets/` (Setup.gs = the user's Code.gs, then Phase2–Phase8). Never create duplicate global names across files.
- Test with the method in [knowledge-base/04-current-implementation.md](knowledge-base/04-current-implementation.md) (all self-tests must have 0 failures). Remove temp files and test packages afterwards.

# Knowledge base — Personal Finance Manager (PFM)

This folder is the project's **memory**: what the app does, why it was built this way, everything that has happened, and how to move it to a real phone and laptop app later.

It has two layers:

| Layer | Who it is for | Files |
|---|---|---|
| **Generic** (product) | Anyone. It describes the app with *plug-in* providers (any broker, any installment plan, any card). | [01-generic-product-spec.md](01-generic-product-spec.md), [03-data-model.md](03-data-model.md), [07-future-app-roadmap.md](07-future-app-roadmap.md) |
| **Personal** (Ibrahim) | Only Ibrahim. It holds his real numbers, providers and preferences. **Private, never share or publish.** | [02-personal-profile.md](02-personal-profile.md) |
| **Project record** | Both | [04-current-implementation.md](04-current-implementation.md), [05-decisions-log.md](05-decisions-log.md), [06-changelog.md](06-changelog.md), [08-open-questions.md](08-open-questions.md) |

## Files

1. [01-generic-product-spec.md](01-generic-product-spec.md): features and requirements, written for any user. It lists which parts are configurable.
2. [02-personal-profile.md](02-personal-profile.md): Ibrahim's setup (Thndr, Valu, card, budgets, goals, rules). 🔒 Private.
3. [03-data-model.md](03-data-model.md): accounts, transaction types, money rules and calculations. The same rules must hold in any future app.
4. [04-current-implementation.md](04-current-implementation.md): how version 1 (Google Form + Sheet + Apps Script) is built, with tabs, menus, schedules, files and how to install.
5. [05-decisions-log.md](05-decisions-log.md): every important decision and the reason for it.
6. [06-changelog.md](06-changelog.md): what changed and when, phase by phase.
7. [07-future-app-roadmap.md](07-future-app-roadmap.md): the plan to turn this into a phone + laptop app, including multi-user (generic vs personal).
8. [08-open-questions.md](08-open-questions.md): things still unknown or waiting for Ibrahim.

Related:
- The user guide: [../User Guide.html](../User%20Guide.html)
- The code: [../google-sheets/](../google-sheets/)
- Rules for the AI assistant: [../AGENTS.md](../AGENTS.md)

## How this stays up to date

After **every** change to the app (code, settings, a new feature, a decision), the assistant must:
1. Add a dated line to [06-changelog.md](06-changelog.md).
2. Add a line to [05-decisions-log.md](05-decisions-log.md) if a choice was made, and why.
3. Update the affected file:
   - a new or changed feature → 01 (generic) and 04 (how it is built)
   - new personal numbers or preferences → 02
   - new data rules → 03
4. Update [../User Guide.html](../User%20Guide.html) if anything the user sees or does has changed.
5. Close or add items in [08-open-questions.md](08-open-questions.md).

These rules are also written in [../AGENTS.md](../AGENTS.md), which the assistant reads automatically in this folder.

**Golden rule for the split:** if a fact is true only for Ibrahim (a provider name, an amount, a date, a preference), it goes in **02**. If it is true for any user, it goes in **01 / 03**, written with a placeholder such as "installment plan (e.g. Valu)".

Last updated: December 2026.

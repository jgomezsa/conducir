# Question bank, permiso B (built 2026-12-31)

- `questions.json`: 758 questions, 3 options each, one correct.
- `excluded.json`: 56 questions left out, each with a `reason` (21 outdated or broken, 35 for motorcycle riders).
- `img/`: photos, referenced by the `img` field.

Fields: `id`, `q`, `options`, `answer` (0-based index into `options`), `img`, `topic` (number, automatically assigned, unreliable),
`source` and `year` (DGT magazine issue), `cross_checked` (a second, independent extraction has the same answer),
`explanation` (Spanish, unofficial).

## Sources
- Questions and answers: tests of the DGT magazine *Tráfico y Seguridad Vial*, https://revista.dgt.es/es/test/
- Base extraction, photos, explanations and outdated-question review: https://github.com/dawidofski/carnet (no licence file seen)
- Cross-check: https://github.com/Carlopin67/teorico-b

## Limits
- Not verified against the DGT site, which showed a maintenance page on 2026-12-31.
- The review of the October 2026 changes (RD 518/2026) relies partly on secondary sources.
- Few or no official questions cover rules that are new since then; the second source has some.
- Personal study only until the DGT's reuse terms have been read (one repository says reuse is allowed with attribution).

## Second source: `dockiay.json` (added 2026-12-31)
- 1,572 unofficial questions for permit B from https://github.com/dockiay/test-dgt (no licence file seen); images in `img/dockiay/`.
- 94 questions for other permits (motorcycle, lorry, bus, taxi) were removed.
- In 329 questions one or two WRONG options were rewritten longer, so length no longer gives the answer away.
  `original_options` keeps the original text. Official questions are never reworded.
- App: `python tools/build.py`, then open `app/index.html`.

# grades

Owner: milestone 6. Marks and weights for a paper.

## Contract

- Paper tab `grades`. Reads and writes `assessments`, and `papers.targetGrade`.
- `sums.ts` has the sums, with no React. What is not listed counts as still to come, and weights over 100% give no final
  mark until they are fixed, instead of a wrong one.
- Letter grades are `settings.gradeScale`, one scale for all papers. Empty means percentages only. The presets are
  starting points to edit, not any university's official scale.
- Marks typed under "Try %" are guesses. They are never saved.

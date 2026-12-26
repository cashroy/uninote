# capture

Owner: milestone 5. Photos of handwriting or paper into notes, and assessments out of paper outlines.

## Scan

- The photos are saved into a note first, unchanged. AI is a second step, so a scan works with no connection. It can be
  done later from Make on that note, or on any picture.
- Photos are read one at a time, and each is saved under its picture as it arrives. If one fails, the rest are kept.
- What is sent is a smaller copy drawn again, without the place and time stored in the photo.

## Outline (`paths.outline(item)`)

- It is first read on the device with plain rules, free and offline. AI is offered as a second try.
- Nothing is saved until the student has been through the list. Lines say when a date or weight is not in the outline,
  has no year, or could have its day and month swapped.
- `saveOutline` makes `tasks` (`source: 'outline'`, `externalId: 'outline:<item>:<name>'`) and, when there is a weight,
  `assessments` linked by `taskId`. Marks with no date, like participation, only make an assessment.
- Reading it again updates what is there. It never changes a mark, a note or what is done.

# Old reports

## Move old notes into Flawtrail

When the user keeps reports in files, read them all before you make anything. Then, for each
programme, find its engagement or make one, and for each report:

1. `submit_finding` with what the file says, its proof as evidence, pictures too, and a `fingerprint` made
   from the file's name, so that a second run adds nothing twice.
2. `bounty_record_report` with its number when it was submitted. For what the platform
   doesn't tell, add where it stands and what it paid.
3. `bounty_left_behind` for test data that is still there.

After that, `bounty_bring_in` makes findings of the reports that are on the platform and
not in the files. Not before it, or you get some of them twice. Ask the user whether new reports
should come in automatically from then on, and give `auto` with their answer.

## Fill in what was brought in

A platform doesn't always give the text of a report, so what `bounty_bring_in` made can be without
one. Do this right after, and whenever the user asks for it:

1. `list_findings`. What is under `empty` says nothing yet, and `canUpdate` names what you may fill in.
2. Find the text that was sent: `bounty_read_report`, the user's files, or ask them for it.
3. `update_finding` with `description`, `steps` and `impact` as they were sent, each in its own field.
   Don't make them better: this is what the programme read. Leave out what you don't have, and say so.

What a person wrote stays as it is, and the answer names what it left alone.

Leave out of the text what was only a note to themselves, and put it in `teamNote`. The same
goes for when it was last tried: don't record a check for something you didn't try just now.
Don't submit or answer anything on the way. Leave the files as they are, and end with a
list of what you moved, what you skipped and why.

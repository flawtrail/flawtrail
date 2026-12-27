# MITRE ATT&CK

Puts techniques from MITRE ATT&CK on findings, and shows what a whole test covers: on the engagement, in the report and in the ATT&CK Navigator.

![The techniques of a finding, with a suggestion and a search](screenshots/finding.png)

Open a finding and look at the side. The plugin suggests techniques from the CWE, the title and the text, and says what each suggestion comes from. **Nothing is set before somebody presses "Add".** There is no official list from CWE to ATT&CK, so a suggestion is a rule of thumb. Under "Find a technique" you search by name, number or words, and choose a tactic. Sub-techniques are in there too. A finding can have 20.

## The whole test

![The tactics and techniques that the findings of an engagement cover](screenshots/matrix.png)

An engagement gets a tab, **ATT&CK**. Every tactic with a technique has a column, and the number says how many findings are behind the technique. Press it to see them. Below are the findings that have none yet. Findings that wait in triage, were dismissed or are false positives don't count.

A tactic without a technique isn't proof that you are safe there. Often nobody tested it, and a pentest isn't an emulation of an attacker.

**Download Navigator layer** gives you a JSON file for MITRE's [ATT&CK Navigator](https://mitre-attack.github.io/attack-navigator/), with the number of findings as the score and their titles as comments. The same file is in the menu of the engagement, as "Export as ATT&CK Navigator layer". It holds the titles of findings, so think about where you open it. The layer is for Enterprise, version 4.5 of the format.

## In the report

![A page of a report with both components](screenshots/report.png)

There are two report components. Type `/` in a section of the report and choose:

- **ATT&CK overview:** the tactics, their techniques and how many findings are behind each.
- **ATT&CK techniques:** a table of techniques, with links to the findings in the report.

They follow the report's theme and language, and come along to PDF and Word. A delivered report keeps the techniques it was delivered with, also when somebody changes them later or you remove the plugin.

## Who sees what

Whoever can read a finding sees its techniques, so system owners do too once the finding is released to them. Only the people who test the engagement can change them. Each change is in the audit log.

## For AI agents

- **Read the ATT&CK techniques of a finding**, with the suggestions.
- **Search ATT&CK techniques** by number, name, words or tactic.
- **Put ATT&CK techniques on a finding.** Only on findings the agent submitted or ones in triage, until a person has checked them. An agent with a token that only reads can't.

## Which ATT&CK it is

It is the whole of ATT&CK for Enterprise, version 20.2: 706 techniques and sub-techniques in 15 tactics, from MITRE's own file. Each has the first sentence of MITRE's description, and a link to the rest. Mobile and ICS aren't in it.

Older texts may use names that are gone. MITRE has split the tactic Defense Evasion into **Stealth** and **Defense Impairment**, and "Impair Defenses" (T1562) is now "Disable or Modify Tools" (T1685).

The list is part of the plugin, so nothing is downloaded and **nothing leaves Flawtrail**. A new version of ATT&CK comes with a new version of the plugin. Findings keep the techniques they have, with the names they got, also when MITRE renames or withdraws one. The Navigator leaves out what its version doesn't have, so the description of the layer names those.

To make the list from a newer file, download `enterprise-attack.json` from [mitre-attack/attack-stix-data](https://github.com/mitre-attack/attack-stix-data) and run `node plugins/attack/scripts/data.ts enterprise-attack.json`.

## What it asks for

It reads engagements and findings, also drafts, because that is when you choose techniques. It changes nothing but its own techniques, and contacts nothing outside Flawtrail.

## MITRE's notice

© The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.

MITRE ATT&CK and ATT&CK are registered trademarks of The MITRE Corporation. This plugin isn't made or approved by MITRE.

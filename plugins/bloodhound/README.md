# BloodHound

Turns data about Active Directory from BloodHound into findings, and proposes attack paths. Press **Import scan** in the triage of an engagement and choose the file. Flawtrail recognises it. Findings land in triage, like those from other imports. Attack paths land under **Attack paths** of the engagement, and stay out of the report until someone puts them in.

![Findings about a domain in triage](screenshots/triage.png)

The plugin has no access to your data and contacts nothing. It only turns the file you upload into proposals.

It reads two kinds of files:

- **What a collector wrote**, as a ZIP or as single JSON files. The plugin goes through the whole domain and proposes what is worth reporting.
- **A graph you saved in BloodHound.** The plugin writes the way you found as an attack path, with one step for each edge and the findings that make it possible.

You can import both. The same weakness then ends up in one finding.

## Data from a collector

On Windows, with SharpHound:

```
SharpHound.exe -c All
```

From Linux or macOS, with bloodhound.py or RustHound:

```
bloodhound-ce-python -d nordlys.example -u ada -ns 192.0.2.10 -c All --zip
rusthound-ce -d nordlys.example -u ada@nordlys.example -z
```

Choose the ZIP as it is. Format versions 4, 5 and 6 can be read, which is everything since SharpHound 4.0. Files of several domains can be in one ZIP, and each domain gets its own findings.

SharpHound collects the most. What a file doesn't have isn't checked, and a warning after the import says so. Sessions and local administrators, for example, need an account that computers answer.

### What becomes a finding

- **Accounts:** Kerberoasting, AS-REP roasting, passwords in attributes and probably in descriptions, accounts that need no password, reversible encryption, privileged accounts with old passwords or ones that never expire, and privileged rights through SID history.
- **Computers:** unconstrained delegation, delegation to systems that control the domain, resource-based delegation, no LAPS, versions of Windows without support, no SMB signing, NTLMv1, sessions of privileged accounts on ordinary computers, and everyone as administrator or with remote access.
- **The domain:** DCSync, an old krbtgt password, a weak password policy, computers that every user can add, and trusts without SID filtering.
- **Rights:** everyone in a privileged group, rights that everyone has over accounts, computers or policies, and rights over what controls the domain that belong to accounts without that role.
- **Certificates (AD CS):** ESC1, ESC2, ESC3, ESC4, ESC6, ESC7, ESC8 and ESC11.

Each of them is one finding for the domain, with everything it is about as targets. The severity goes up when privileged accounts or systems are affected. Privileged means what is in a group such as Domain Admins, also through other groups, and the domain controllers, certification authorities and policies that control the domain.

The values of passwords and the texts of descriptions are never in a finding.

If any account in the domain can get to Domain Admins, you also get up to three attack paths that show how, with at most eight steps. They only have steps that work by themselves, so no password that has to be guessed first.

### What is left out

- Disabled and deleted accounts, and rights that administrators have anyway.
- What isn't known. A computer that didn't answer isn't reported as one without SMB signing.
- Long lists that only inform: who is privileged, privileged accounts that can be delegated, accounts and computers nobody uses, and passwords that never expire. Turn on **Include informational issues** when you import to get them.
- AD CS weaknesses that depend on settings of the domain controllers (ESC9, ESC10, ESC13 and others), unless a graph has them.
- Data from AzureHound about Entra ID and Azure.

## A graph from BloodHound

In BloodHound CE, open a path or the result of a search under **Explore** and press **Export**. You get a JSON file with what is on the screen.

![A proposed attack path](screenshots/path.png)

- **Where a path starts:** at what you marked as owned. If nothing is, at the objects that nothing leads to.
- **Where it ends:** at the domain or Domain Admins, or else at anything in tier zero. If the graph has neither, where the graph ends.
- **How many:** up to five, the shortest first. Ways that only differ in who is a member of a group count as one.

Edges that are a weakness by themselves, such as a right over an account or a session of an administrator, become findings, and the steps point at them. A membership is only a step. Rights that no path uses are left out and counted in a warning.

The steps say what BloodHound's data shows, not what you did. Change the texts when you walked the path, and add your evidence.

## Good to know

- **The files are sensitive.** They describe every account in the domain and the ways to take it over, and may have passwords in them. Send and keep them as you would keep a list of passwords, and delete them when the test is over.
- A ZIP can be 25 MB. Unpacked, one file can be 150 MB and all of them 300 MB. The file with the users reaches that at around 33,000 accounts, or later when their access lists are short. SharpHound can collect a part of the domain with `--searchbase`. Put the files of all parts in one ZIP.
- Importing a later collection adds what is new to the findings that are there. It doesn't change their texts or their severity, and it doesn't close what was solved.
- Flawtrail keeps the first 500 targets of a finding. Privileged ones come first, and the evidence says how many there are.
- Ages are counted from the day the data was collected, not from the day you import it.
- Names come from the domain that is tested, so they are untrusted. Invisible and control characters are removed from them, and long ones are cut.

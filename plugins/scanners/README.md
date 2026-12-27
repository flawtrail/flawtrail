# More scanners

Imports results from scanners that Flawtrail doesn't read without a plugin:

- **Networks:** Nmap, testssl.sh, OpenVAS / Greenbone, Qualys and Rapid7 InsightVM / Nexpose
- **Web applications:** Acunetix, Invicti / Netsparker, Nikto and Qualys WAS
- **Cloud accounts:** Prowler and ScoutSuite
- **Active Directory:** PingCastle
- **Anything else as CSV:** [describe the file once](#any-other-csv-file)

Press **Import scan** in the triage of an engagement and choose the file. Flawtrail recognises which scanner it is from. Everything lands in triage, like other imports: nothing becomes a finding before someone accepts it.

![Results from Nmap in triage](screenshots/triage.png)

The plugin has no access to your data and contacts nothing. It only turns the file you upload into proposals.

The same problem on several hosts becomes one finding with several targets. Importing a file twice, or a later scan of the same hosts, updates what is there instead of adding copies.

## Nmap

```
nmap -sV -sC -oX scan.xml 192.0.2.0/24
```

`-oX` is what makes the file. `-sV` finds out what runs on each port and `-sC` runs the standard scripts. To look for known vulnerabilities and weak TLS too:

```
nmap -sV --script "default,vuln,ssl-enum-ciphers" -oX scan.xml 192.0.2.0/24
```

Scripts in the group `vuln` can disturb fragile systems. Use them only where you may.

An open port is not a finding. These are:

- **What a script calls vulnerable**, such as `ssl-heartbleed` or `smb-vuln-ms17-010`. “Likely vulnerable” counts too, and the text says so.
- **Weaknesses that well-known scripts show:** old TLS versions and weak ciphers, expired, weak or self-signed certificates, anonymous FTP, risky HTTP methods, a public `.git` folder, SMB without signing and SMB 1, guessed SNMP names, default passwords, and MySQL, MongoDB, Redis, VNC or X11 without a password.
- **Known CVEs for a version** (the script `vulners`), one finding for each product. The text says that only version numbers were compared.
- **Services that are better kept away from others**, as at most four findings with low severity: services without encryption, databases, remote control and file sharing.

Left out: hosts that are down, ports that aren't open, and the list of all open ports. Turn on **Include informational issues** when you import to get that list, as one finding with the ports of every host as evidence.

Files from Masscan (`-oX`) work too.

## testssl.sh

```
testssl.sh --jsonfile scan.json https://www.example.com
testssl.sh --jsonfile scan.json --file hosts.txt
```

`--jsonfile-pretty` works as well.

testssl.sh reports every check by itself, so one server easily has thirty lines. Lines that are solved together become one finding: old versions, weak ciphers, certificate trust, certificate expiry, HSTS and so on. Attacks with a fix of their own, such as Heartbleed and ROBOT, stay apart. Checks that the plugin doesn't know become a finding under their own name. The severity is that of the worst line, and the evidence has all of them.

Left out: checks that passed or only inform (include informational issues to get them as one finding), and the overall grade, which only sums up the rest. Checks that couldn't run are listed as a warning after the import, because the scan says nothing about them.

## OpenVAS / Greenbone

In the web interface, open the report, choose **Download** and pick the format **XML**. Other formats, such as PDF, CSV and TXT, can't be read. With GMP:

```
gvm-cli socket --xml '<get_reports report_id="…" details="1" ignore_pagination="1" filter="apply_overrides=1 min_qod=70 rows=-1"/>' > report.xml
```

Every test becomes one finding, with the hosts where it was seen and what the scanner saw at each as evidence.

- **How sure the scanner is.** Greenbone gives every result a quality of detection. Under 70% it often means that only a version number was compared, and Greenbone hides those by default. If they are in your file they are imported, but the evidence says so and a warning after the import counts them.
- **Severity.** It follows the score in the report, including changes your team made in Greenbone. The evidence then also has the original score.
- **CVSS.** Vectors of version 3 and 4 are used. Version 2 is only mentioned in the evidence.

Left out: “Log” results (include informational issues to get them), results marked as false positive in Greenbone, and in a comparison of two scans what the newer one no longer found.

## Qualys

Any of these files works:

- **The results of a scan:** in VMDR, open **Scans**, choose the scan and download its results as **XML** or **CSV**.
- **A report** on hosts, as **XML** or **CSV**. Its template has to include the details of the vulnerabilities, also threat, impact, solution and results.
- **A WAS report** on a scan or a web application, as **XML**.

Each QID becomes one finding, with the hosts and ports, or the pages, that have it. A scan, a report and a CSV file give the same finding for the same QID.

- **Severity.** Level 5 becomes critical, 4 high, 3 medium, and 2 and 1 low. If your team changed the level in Qualys, the changed one counts, and for a scan as XML the evidence has the original too.
- **Potential vulnerabilities** are imported, but marked as uncertain, and the evidence says so.
- **CVSS.** Vectors of version 3 and 4 are used. Version 2 is only mentioned in the evidence.
- **Web applications.** The evidence has the first payload that worked, with its request and response.

Left out: “Information gathered” (include informational issues to get it), and what is fixed or ignored in Qualys. For sensitive content that WAS found, such as card numbers, you get the page but not the content.

The list of detections from the API (`HOST_LIST_VM_DETECTION_OUTPUT`) has only numbers and no texts, so it can't be read. If a CSV report isn't recognised, choose Qualys in the list when you import.

## Rapid7 InsightVM / Nexpose

Create a report in the format **XML Export 2.0**. **Simple XML** has no descriptions, so it can't be read.

Each vulnerability becomes one finding, with the hosts and ports that have it and what InsightVM saw at each.

- **Severity.** InsightVM gives each vulnerability a number from 1 to 10. It is read like a CVSS score: 9 and 10 become critical, 7 and 8 high, 4 to 6 medium, and 1 to 3 low. InsightVM itself says critical from 8 and severe from 4.
- **How sure InsightVM is.** The evidence says if it used the weakness, only compared a version, or isn't sure. The last kind is marked as uncertain.
- **CVSS.** A vector of version 3 or 4 is used if the file has one. Version 2 is only mentioned in the evidence.

Left out: tests that found nothing, and vulnerabilities with an exception in InsightVM. A warning after the import counts the exceptions.

## Acunetix

Open the scan and export it as **XML**.

Problems with the same name become one finding, with every page that has them. The evidence has the parameter, what Acunetix saw, and the request and response. The severity is the one from Acunetix.

Left out: informational results (include informational issues to get them), and what is marked as a false positive in Acunetix.

Acunetix 360 writes the format of Invicti, and that works too.

## Invicti / Netsparker

- **Invicti Standard and Netsparker:** export the scan as the report **Vulnerabilities List** in XML.
- **Invicti Enterprise and Acunetix 360:** export the vulnerabilities of a scan as XML.

Problems of the same type become one finding, with every page that has them. The severity is the one from Invicti. What Invicti didn't confirm is marked as uncertain, and the evidence says how sure it is.

Left out: “Best practice” and “Information” (include informational issues to get them), and what is fixed, accepted, ignored or a false positive in Invicti. “Fixed (Unconfirmed)” is imported, because nobody has checked it.

## Nikto

```
nikto -h https://www.example.com -Format json -output scan.json
```

`-Format xml` works as well. JSON from version 2.5 with several servers in it is broken, and is repaired.

Nikto doesn't say how severe something is, and has one sentence for each result. So everything gets low severity, except a default password that works, which gets high. These are put together, whatever page they are on: missing security headers, cookies without flags, folders that are listed, risky HTTP methods, and pages that “might be interesting”. Software that is out of date becomes one finding for each product. Everything else is a finding for each test of Nikto. Check them by hand before you accept them.

Left out: what Nikto only mentions, such as uncommon headers and allowed methods without a risk (include informational issues to get it as one finding). The password of a default account isn't imported.

## Prowler

```
prowler aws
```

Choose the file that ends with `.ocsf.json` in the folder `output`, or the CSV file beside it. Both give the same, for every cloud that Prowler knows. If the file is larger than 25 MB, put it in a ZIP: inside it, a file can be 150 MB.

Each check that failed becomes one finding, with the resources as targets and what Prowler says about each as evidence. The severity is the one from Prowler. Titles start with “Check failed”, because Prowler's own say how things should be.

Left out:

- checks that passed, and results that are muted in Prowler
- informational results (include informational issues to get them)
- checks that somebody has to do by hand; a warning after the import counts them
- the configuration of each resource, which can have passwords in it

Files from the folder `compliance`, and from Prowler 3 and older as JSON, can't be read.

## ScoutSuite

```
scout aws
```

Choose `scoutsuite_results_….js` in the folder `scoutsuite-report/scoutsuite-results`, or a ZIP of it if it is larger than 25 MB. It works for every cloud that ScoutSuite knows.

Each rule that flagged something becomes one finding, with the resources as targets. ScoutSuite has two levels: “danger” (red in its report) becomes high and “warning” (yellow) medium. It doesn't tell how bad one rule is compared to another, so look at the severity before you accept. The evidence says which setting of each resource it is about.

Left out: rules that flagged nothing, and the configuration of the account. The file has all of it, also start scripts and variables with passwords in them. Only names and ids are read.

## PingCastle

```
PingCastle.exe --healthcheck --server corp.example --level Full
```

Choose the file `ad_hc_….xml`, not the HTML report. With `--level Full` it also has the accounts and computers that each rule is about. An encrypted report has to be decrypted with PingCastle first.

Each rule that the domain breaks becomes one finding, with the domain as target. PingCastle's explanations aren't in the XML file, so the plugin has texts of its own for the rules it knows. For a new rule you get what the file says, and a link to PingCastle's list.

The severity follows the points and the legend in PingCastle's report: more than 30 becomes high, 10 to 30 medium, and 1 to 9 low. Nothing becomes critical, because points say how far a domain is from good practice and not how easy it is to break in. Some rules, such as a missing update for MS17-010, deserve it: raise those yourself.

Left out: rules with 0 points (include informational issues to get them), and passwords. For passwords in group policies you get the policy and the user name.

## Any other CSV file

For a tool that nothing else reads, or a list somebody keeps in Excel, an administrator describes the file once. After that, everybody imports files like it with **Import scan**.

1. Open **Settings**, **Plugins**, **More scanners**, and then **Your own CSV formats**.
2. Choose a file that the tool made, with some results in it. The file stays in your browser. Kept are only the names of its columns, the words for severities, and the values you leave rows out by.
3. Check which column is the title, the severity, the target and so on. Most of it is filled in already. What the file doesn't have, such as a recommendation, can be the same text for every finding.
4. Say what the words for severities mean, such as “Urgent” is critical. Scores from 0 to 10 work too, also with a decimal comma.
5. Look at the findings that come out, and save.

![A format with the findings that come out of the example](screenshots/format.png)

- **Rows that belong together.** Rows with the same title become one finding with all their targets. You can go by an identifier of the tool instead, or make a finding of every row.
- **Rows to leave out,** such as the ones with the status “Closed”.
- **Recognising files.** A file belongs to a format when it has all of its columns, in any order. Lines above the names of the columns don't matter. If two formats fit, the one that knows more of the columns is used. If that doesn't settle it, Flawtrail says which ones fit, and you choose under **Scanner**.
- **Words that the format doesn't know** get medium severity, or what you choose, and a warning after the import names them.
- **Sharing.** **Save as a file** gives a small JSON file. Somebody else chooses it where you choose an example, looks through it and saves it. It has the names of the columns, the words and your own texts in it, and nothing from the results.

Semicolons, commas, tabs and `|` work, and so do UTF-8, UTF-16 and the Windows-1252 that Excel writes. Formulas in cells stay text. An Excel workbook (`.xlsx`) has to be saved as CSV first. 50,000 rows are no problem. One import gives at most 2,000 findings, the most severe first.

## Good to know

- A file can be 25 MB. Split a larger scan by network.
- **Passwords and keys.** Files from scanners often have what the scanner was signed in with, or found. Passwords, tokens, private keys and the values of cookies are left out of the evidence where they are written in the usual ways, such as `password=…` or `Authorization: …`. A table or a page can have them in other ways, so look at the evidence before you accept a finding.
- Texts from a scanner's own database, such as descriptions and solutions, are imported as they are. Check that your licence lets you use them in a report.
- Flawtrail keeps ten pieces of evidence for a finding. All targets are listed, also when there are more.
- What scanned servers say about themselves is untrusted. Invisible and control characters are removed from it, and long texts are cut.

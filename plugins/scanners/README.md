# More scanners

Imports results from three scanners that Flawtrail doesn't read by itself: Nmap, testssl.sh and OpenVAS / Greenbone. Press **Import scan** in the triage of an engagement and choose the file. Flawtrail recognises which scanner it is from. Everything lands in triage, like other imports: nothing becomes a finding before someone accepts it.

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

## Good to know

- A file can be 25 MB. Split a larger scan by network.
- Flawtrail keeps ten pieces of evidence for a finding. All targets are listed, also when there are more.
- What scanned servers say about themselves is untrusted. Invisible and control characters are removed from it, and long texts are cut.

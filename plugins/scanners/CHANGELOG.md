# Changelog

## 1.1.0

Eight more scanners:

- **Qualys:** scan results and reports as XML or CSV, and WAS reports as XML.
- **Rapid7 InsightVM / Nexpose:** XML Export 2.0.
- **Acunetix** and **Invicti / Netsparker:** XML.
- **Nikto:** JSON and XML.
- **Prowler** and **ScoutSuite** for cloud accounts. Each check is one finding with its resources.
- **PingCastle** for Active Directory. Each rule is one finding, with what to do about it.

Passwords, keys and session cookies that a file shows in the usual ways are now left out of the
evidence, for every scanner. The README says what that can't promise.

**Your own CSV formats.** For tools that nothing else reads: choose an example in Settings, check
which column is the title, the severity and so on, and see the findings that come out of it. Files
like it are then recognised and imported like any other scan. You can edit, copy, turn off, delete
and share formats.

This version needs Flawtrail 0.1.0-beta.12.

## 1.0.3

The first public version.

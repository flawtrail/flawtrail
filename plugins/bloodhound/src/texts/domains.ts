import type { Text } from "../texts.ts";
import { attack, learn } from "./links.ts";

export const DOMAINS = {
  "krbtgt-old": {
    title: "The key behind all Kerberos tickets is very old",
    description: "Every Kerberos ticket in {domain} is signed with the password of the account krbtgt. Windows doesn't change that password by itself. The evidence says when it was last done.",
    impact: "Whoever once got a copy of this key can still make tickets for any account, administrators included (a golden ticket). That works until the password has been changed twice, also after all other passwords were changed.",
    recommendation: [
      "1. Check that replication between the domain controllers works.",
      "2. Reset the password of krbtgt once. Any value will do, because Windows chooses its own.",
      "3. Wait until all domain controllers have it and all tickets have run out, at least 10 hours, and reset it a second time. The old key is only gone after that.",
      "4. Repeat this twice a year, and whenever someone with these rights leaves or after a break-in.",
      "",
      "To check: `Get-ADUser krbtgt -Properties PasswordLastSet`.",
    ].join("\n"),
    references: [learn("windows-server/identity/ad-ds/manage/forest-recovery-guide/ad-forest-recovery-reset-the-krbtgt-password"), attack("T1558.001")],
    cwe: 262,
  },
  "password-policy": {
    title: "The password policy of the domain is weak",
    description: "The default password policy of {domain} allows passwords that are easy to guess, or lets someone guess without an end. The evidence has the settings. BloodHound doesn't collect policies for single groups (fine-grained password policies), so accounts with a stricter one aren't taken into account.",
    impact: "Attackers try a few common passwords on every account. With short passwords or without a lockout, that nearly always works for somebody. Stolen hashes of short passwords are found within hours.",
    recommendation: [
      "1. Ask for at least 14 characters. Longer passwords help more than special characters and regular changes.",
      "2. Refuse common words and the name of your company, for example with Microsoft Entra Password Protection.",
      "3. Lock an account for about 15 minutes after 10 wrong passwords.",
      "4. Turn off “Store passwords using reversible encryption”.",
      "5. Ask for more on privileged and service accounts, with a fine-grained password policy.",
      "",
      "To check: `Get-ADDefaultDomainPasswordPolicy` and `Get-ADFineGrainedPasswordPolicy -Filter *`.",
    ].join("\n"),
    references: [learn("entra/identity/authentication/concept-password-ban-bad-on-premises"), learn("microsoft-365/admin/misc/password-policy-recommendations"), attack("T1110.003")],
    cwe: 521,
  },
  "machine-account-quota": {
    title: "Every user can add computers to the domain",
    description: "The setting `ms-DS-MachineAccountQuota` of {domain} is higher than 0. That many computers can be added by every user, without asking anyone. 10 is what Windows sets by default.",
    impact: "An attacker with any account can make a computer account and knows its password. By itself that gives little. It is the missing piece in several other attacks: resource-based delegation, certificate templates for computers, and rights given to Domain Computers.",
    recommendation: [
      "1. Set it to 0: `Set-ADDomain -Identity <domain> -Replace @{\"ms-DS-MachineAccountQuota\"=\"0\"}`.",
      "2. Give the people or the tool that adds computers the right to do so in the units where they belong.",
      "3. Look at computers that users added themselves. They have the attribute `mS-DS-CreatorSID`.",
      "",
      "To check: `Get-ADObject (Get-ADDomain).DistinguishedName -Properties ms-DS-MachineAccountQuota`.",
    ].join("\n"),
    references: [learn("troubleshoot/windows-server/active-directory/default-workstation-numbers-join-domain"), attack("T1136.002")],
    cwe: 276,
  },
  "trust-sid-filtering": {
    title: "Trusted domains can hand out rights here",
    description: "{domain} trusts other domains outside its own forest, and doesn't check which rights their tickets bring along (SID filtering is off). A ticket from there can claim to belong to a group here.",
    impact: "Whoever controls the other domain can give themselves rights in this one, up to full control. The two are then only as safe as the weaker of them.",
    recommendation: [
      "1. Ask whether the trust is still needed. Remove it when it isn't.",
      "2. Find out whether anyone still uses SID history from a migration. That is the usual reason why filtering is off.",
      "3. Turn filtering on. For a trust with a single domain: `netdom trust <this domain> /domain:<other domain> /quarantine:yes`. For a trust with a forest: `netdom trust <this domain> /domain:<other domain> /enablesidhistory:no`.",
      "4. Allow only the people who need it to sign in over the trust (selective authentication).",
      "",
      "To check: `Get-ADTrust -Filter * -Properties SIDFilteringQuarantined,SIDFilteringForestAware`.",
    ].join("\n"),
    references: [learn("previous-versions/windows/it-pro/windows-server-2003/cc755321(v=ws.10)"), attack("T1134.005")],
    cwe: 284,
  },
} satisfies Record<string, Text>;

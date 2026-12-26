import type { Text } from "../texts.ts";
import { ACCESS_MODEL, attack, learn, PROTECTED_GROUPS, SECURING_AD } from "./links.ts";

/** How to take a right away, which is the same for all of these. */
const REMOVE = [
  "2. Remove the entry on the object itself. If the evidence says “inherited”, it was set on a unit above it: remove it there. In **Active Directory Users and Computers**, turn on **Advanced Features** and open **Security → Advanced**.",
  "3. If the right is “Owns”, make Domain Admins the owner instead.",
];

export const RIGHTS_TEXTS = {
  "dcsync": {
    title: "Accounts can copy all password hashes of the domain (DCSync)",
    description: "These accounts may ask a domain controller for the secrets of every account, as domain controllers do among themselves. That takes the rights “Replicating Directory Changes” and “Replicating Directory Changes All” on {domain}, or full control of it. Only the built-in groups of administrators and domain controllers need them.",
    impact: "Whoever controls one of these accounts gets the password hash of every user and of krbtgt, over the network and without touching a domain controller. That is full control of the domain, also in the long run.",
    recommendation: [
      "1. Find out what each account is for. Products that copy the directory, such as Microsoft Entra Connect with password hash synchronisation, need this right. Little else does.",
      "2. Take the rights away from all others: open the properties of the domain in **Active Directory Users and Computers**, then **Security**.",
      "3. Protect the accounts that keep it, and the servers they run on, as well as a domain controller.",
      "4. If an account had the right without a reason, look for signs that it was used (event 4662 on the domain controllers). When in doubt, change the password of krbtgt twice and those of all privileged accounts.",
      "",
      "To check: `(Get-Acl 'AD:\\<distinguished name of the domain>').Access | Where-Object ObjectType -in '1131f6aa-9c07-11d1-f79f-00c04fc2dcd2','1131f6ad-9c07-11d1-f79f-00c04fc2dcd2'`.",
    ].join("\n"),
    references: [attack("T1003.006"), learn("troubleshoot/windows-server/windows-security/grant-replicating-directory-changes-permission-adma-service")],
    cwe: 732,
  },
  "everybody-privileged": {
    title: "Everyone in the domain is in a privileged group",
    description: "A group that everyone is in, or almost everyone, is inside a group that controls {domain}. The evidence says which.",
    impact: "Every account in the domain has these rights, also that of an intern or of an attacker who guessed one password. There is nothing left to break into.",
    recommendation: [
      "1. Take the group out now: `Remove-ADGroupMember -Identity <privileged group> -Members <group>`.",
      "2. Find out how long it was in there, and who put it there (event 4728, 4732 or 4756 on the domain controllers).",
      "3. In that time everyone could have copied all passwords. Change those of privileged accounts, and that of krbtgt twice.",
      "4. Get a message whenever a member is added to these groups.",
      "",
      "To check: `Get-ADGroupMember '<privileged group>'`.",
    ].join("\n"),
    references: [PROTECTED_GROUPS, attack("T1078.002")],
    cwe: 269,
  },
  "rights-everybody": {
    title: "Everyone in the domain can change or take over objects",
    description: "A group that everyone is in, or almost everyone, such as Domain Users or Authenticated Users, has far-reaching rights over these objects in {domain}. The evidence names the rights as BloodHound calls them. GenericAll is full control. WriteDacl, WriteOwner and Owns are enough to give yourself full control. ForceChangePassword sets a new password without knowing the old one. AddMember adds someone to a group.",
    impact: "An attacker with any account can take these objects over: reset passwords, join groups, read the local administrator password of computers, or change what a group policy does. If one of them controls the domain, so does everyone.",
    recommendation: [
      "1. Start with the objects marked as privileged.",
      ...REMOVE,
      "4. Give the right to a small group instead, if someone needs it, and only for the one thing they do.",
      "5. Find out how it got there. It is often an installation guide or a delegation in a hurry, and then there are more.",
      "",
      "To check: `(Get-Acl 'AD:\\<distinguished name>').Access`, or collect with BloodHound again.",
    ].join("\n"),
    references: [attack("T1098"), attack("T1222.001"), SECURING_AD],
    cwe: 732,
  },
  "rights-privileged": {
    title: "Accounts without that role can take over the domain through their rights",
    description: "These accounts and groups aren't administrators of {domain}, but have rights over objects that control it: privileged accounts and groups, domain controllers, the domain itself, or policies that apply to those. The evidence names the rights as BloodHound calls them. GenericAll is full control. WriteDacl, WriteOwner and Owns are enough to give yourself full control. ForceChangePassword sets a new password without knowing the old one. AddMember adds someone to a group.",
    impact: "Whoever controls one of these accounts can take over the domain in one or two steps. Nobody protects them as well as an administrator, because nobody knows that they are.",
    recommendation: [
      "1. Ask for each entry whether someone needs it. Usually it is left from an installation, or was given for one task.",
      ...REMOVE,
      "4. If an account has to keep the right, treat it as privileged: protect it, and the machines where it is used, as well as a domain administrator.",
      "",
      "To check: `(Get-Acl 'AD:\\<distinguished name>').Access`, or collect with BloodHound again.",
    ].join("\n"),
    references: [attack("T1098"), PROTECTED_GROUPS, ACCESS_MODEL],
    cwe: 732,
  },
  "rights-on-path": {
    title: "Rights over other accounts are part of a way to control of the domain",
    description: "These accounts and groups have rights over others in {domain}. Each right by itself may be meant, for a helpdesk for example. BloodHound shows that together they form a way from an ordinary account to control of the domain. The evidence names the rights as BloodHound calls them. GenericAll is full control. WriteDacl, WriteOwner and Owns are enough to give yourself full control. ForceChangePassword sets a new password without knowing the old one. AddMember adds someone to a group.",
    impact: "Whoever controls the first account can take over the next one, and so on. The attack paths of this engagement show where it leads.",
    recommendation: [
      "1. Ask for each entry whether someone needs it. Removing one is enough to close a path, but another may lead the same way.",
      ...REMOVE,
      "4. If a helpdesk has to reset passwords, let it do so only for ordinary users, in a unit without service accounts and administrators.",
      "",
      "To check: `(Get-Acl 'AD:\\<distinguished name>').Access`, or collect with BloodHound again.",
    ].join("\n"),
    references: [attack("T1098"), ACCESS_MODEL],
    cwe: 732,
  },
} satisfies Record<string, Text>;

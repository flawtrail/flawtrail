import type { About } from "./issues.ts";

// What the rules of PingCastle are about, in our own words. Rules that are solved
// the same way share a text, and each has its own title. New rules that aren't
// here get what PingCastle says in the file.
//
// The rules: https://www.pingcastle.com/PingCastleFiles/ad_hc_rules_list.html

interface Advice {
  titles: Record<string, string>;
  description: string;
  recommendation: string;
  cwe?: number;
  references?: string[];
}

const ADVICE: Advice[] = [
  // ── Passwords ──
  {
    titles: { "A-Krbtgt": "Password of krbtgt hasn't been changed for a long time" },
    description: "Every Kerberos ticket in the domain is signed with the key of the account krbtgt. Someone who once got hold of that key, for example from an old backup, can make tickets for any user until the password has been changed twice.",
    recommendation: "Change the password of krbtgt twice, with at least ten hours in between so that tickets in use can run out. Repeat it once or twice a year.",
    cwe: 262,
  },
  {
    titles: { "A-PwdGPO": "Passwords are stored in group policies" },
    description: "Group policies can hold passwords for accounts, tasks and drives. The key they are encrypted with is public, and every user in the domain can read the files.",
    recommendation: "Remove the passwords from the policies, and delete old copies of the files in SYSVOL. Change every password that was there. Use Windows LAPS for local administrators.",
    cwe: 260,
    references: ["https://support.microsoft.com/kb/2962486"],
  },
  {
    titles: { "A-ReversiblePwd": "A policy stores passwords so that they can be read", "S-Reversible": "Passwords of users are stored so that they can be read", "S-C-Reversible": "Passwords of computers are stored so that they can be read" },
    description: "The passwords are stored with reversible encryption, which is close to clear text. Anyone who gets the database of the domain gets them all.",
    recommendation: "Turn off “Store passwords using reversible encryption” in the policies and on the accounts, and change the passwords afterwards.",
    cwe: 257,
  },
  {
    titles: { "A-UnixPwd": "Passwords are kept in readable attributes" },
    description: "The attributes unixUserPassword or userPassword have a value on some accounts. They are often filled in by scripts for Unix systems and can be read by others.",
    recommendation: "Clear the attributes, change the passwords, and find what writes them.",
    cwe: 522,
  },
  {
    titles: { "S-PwdNotRequired": "Accounts are allowed to have no password" },
    description: "The accounts have a flag that lets them have an empty password, whatever the password policy says.",
    recommendation: "Remove the flag PASSWD_NOTREQD from the accounts, and give those that need it a new password.",
    cwe: 521,
  },
  {
    titles: { "S-PwdNeverExpires": "Passwords never expire" },
    description: "The passwords of these accounts stay the same until somebody changes them by hand. One that leaked years ago still works.",
    recommendation: "Remove the setting from people's accounts. Use group managed service accounts for services, so that Windows changes the password.",
    cwe: 262,
  },
  {
    titles: { "A-MinPwdLen": "Password policy allows short passwords" },
    description: "At least one password policy accepts passwords of fewer than eight characters. They can be guessed or cracked quickly.",
    recommendation: "Require longer passwords, for example 14 characters, and block common ones.",
    cwe: 521,
  },
  {
    titles: { "A-LimitBlankPasswordUse": "Accounts without a password can sign in over the network" },
    description: "A policy turns off the protection that keeps local accounts with an empty password from being used over the network.",
    recommendation: "Turn on “Limit local account use of blank passwords to console logon only” again.",
    cwe: 521,
  },
  {
    titles: { "S-PwdLastSet-45": "Computers haven't changed their password for 45 days", "S-PwdLastSet-90": "Computers haven't changed their password for three months", "S-PwdLastSet-DC": "Domain controllers don't change their password", "S-PwdLastSet-Cluster": "Cluster accounts don't change their password", "A-DCRefuseComputerPwdChange": "Domain controllers refuse new passwords for computers" },
    description: "A computer in the domain normally changes its password every 30 days. When it doesn't, a password that was stolen once keeps working.",
    recommendation: "Find out why: a setting that turns it off, a computer that is restored from an old image, or one that is gone. Remove the setting, and delete accounts of computers that no longer exist.",
    cwe: 262,
  },
  {
    titles: { "A-LAPS-Not-Installed": "Passwords of local administrators aren't managed", "A-LAPS-Joined-Computers": "Users can read the LAPS password of computers they added" },
    description: "When computers share the password of their local administrator, taking over one means taking over all of them.",
    recommendation: "Use Windows LAPS, so that each computer has its own password that changes, and check who can read them.",
    cwe: 1391,
    references: ["https://learn.microsoft.com/windows-server/identity/laps/laps-overview"],
  },
  {
    titles: { "A-SmartCardRequired": "Accounts with a smart card have an old password underneath", "A-SmartCardPwdRotation": "Passwords behind smart cards aren't changed automatically" },
    description: "An account that signs in with a smart card still has a password hash, which never expires. Someone who has the hash doesn't need the card.",
    recommendation: "Turn on automatic change of these passwords in the domain, or turn “Smart card is required” off and on again for each account.",
    cwe: 262,
  },
  // ── Kerberos and NTLM ──
  {
    titles: { "S-NoPreAuthAdmin": "Administrators can be attacked without signing in (AS-REP roasting)", "S-NoPreAuth": "Accounts can be attacked without signing in (AS-REP roasting)" },
    description: "The accounts don't need Kerberos pre-authentication. Anyone on the network can ask for something encrypted with their password, and guess the password offline.",
    recommendation: "Turn off “Do not require Kerberos preauthentication” on the accounts, and change their passwords.",
    cwe: 522,
  },
  {
    titles: { "P-Kerberoasting": "Passwords of administrators can be guessed offline (Kerberoasting)" },
    description: "Accounts with high privileges have a service name. Every user in the domain can ask for a ticket to such a service and guess the password of the account from it, without anyone noticing.",
    recommendation: "Remove the service names from administrators. Run services with group managed service accounts, and only with the rights they need.",
    cwe: 522,
  },
  {
    titles: { "S-DesEnabled": "Accounts use Kerberos with DES", "S-AesNotEnabled": "Service accounts don't use AES for Kerberos", "T-AlgsAES": "AES isn't turned on for trusts" },
    description: "Kerberos can still use old encryption for these. It can be broken, or makes it much faster to guess a password.",
    recommendation: "Allow only AES. Change the password of the accounts afterwards, because the new keys are made when it is set.",
    cwe: 327,
  },
  {
    titles: { "S-OldNtlm": "Old NTLMv1 and LM are allowed", "A-LMHashAuthorized": "Policy allows LM hashes" },
    description: "NTLMv1 and LM are so weak that a password can be found from a captured sign-in within a day.",
    recommendation: "Find out what still uses them with the audit of NTLM. Then set the LAN Manager authentication level to “Send NTLMv2 response only. Refuse LM & NTLM”, and stop storing LM hashes.",
    cwe: 327,
  },
  {
    titles: { "S-KerberosArmoring": "Computers don't use Kerberos armoring", "S-KerberosArmoringDC": "Domain controllers don't offer Kerberos armoring" },
    description: "Kerberos armoring (FAST) protects the first step of signing in, so that a password can't be guessed from it.",
    recommendation: "Turn it on for the domain controllers first and for the computers after that. Old systems don't know it, so test before you require it.",
  },
  // ── The network ──
  {
    titles: { "S-SMB-v1": "Domain controllers accept SMB 1" },
    description: "SMB 1 is an old version of file sharing without modern protection. WannaCry and others spread through it.",
    recommendation: "Remove SMB 1 from the domain controllers, and from other computers when nothing needs it.",
  },
  {
    titles: { "A-SMB2SignatureNotEnabled": "SMB signing is turned off", "A-SMB2SignatureNotRequired": "SMB signing isn't required", "A-HardenedPaths": "Computers don't check where policies come from (hardened paths)" },
    description: "Without a signature, someone in between can change what computers and domain controllers send each other, or pass on a sign-in and act as that user.",
    recommendation: "Require SMB signing with a policy, and turn on hardened UNC paths for SYSVOL and NETLOGON.",
    cwe: 347,
  },
  {
    titles: { "A-DCLdapSign": "Domain controllers don't require LDAP signing", "A-LDAPSigningDisabled": "LDAP signing is turned off by policy", "A-DCLdapsChannelBinding": "LDAPS isn't bound to its connection (channel binding)" },
    description: "Someone in between can pass on the sign-in of a user or a computer to a domain controller, and change the directory in their name.",
    recommendation: "Require LDAP signing and channel binding on every domain controller. Turn on logging first, to see which programs would stop working.",
    cwe: 347,
    references: ["https://support.microsoft.com/kb/4520412"],
  },
  {
    titles: { "A-DCLdapsProtocol": "Domain controllers accept SSL 2 or SSL 3 for LDAPS", "A-DCLdapsProtocolAdvanced": "Domain controllers accept TLS 1.0 or 1.1 for LDAPS", "A-WSUS-SslProtocol": "The update server accepts old versions of SSL" },
    description: "Old versions of SSL and TLS have weaknesses that let someone in between read or change traffic.",
    recommendation: "Allow only TLS 1.2 and newer in Schannel.",
    cwe: 327,
  },
  {
    titles: { "A-DC-Spooler": "The print service runs on domain controllers", "A-DC-Coerce": "Domain controllers can be made to sign in somewhere else", "A-DC-WebClient": "The WebClient service runs on domain controllers" },
    description: "Any user can ask these services to make the domain controller connect to a computer they choose. It signs in there with its own account, and that sign-in can be passed on to take over the domain.",
    recommendation: "Turn off the services Print Spooler and WebClient on domain controllers, block RPC calls that nothing needs, and require signing for LDAP and SMB so that a sign-in can't be passed on.",
    cwe: 441,
  },
  {
    titles: { "A-NoGPOLLMNR": "Computers look up names with LLMNR" },
    description: "When DNS has no answer, computers ask everyone on the network. Anyone can answer, and gets the sign-in of the user who asked.",
    recommendation: "Turn off multicast name resolution with a policy, and NetBIOS over TCP/IP too.",
    cwe: 300,
  },
  {
    titles: { "A-DnsZoneUpdate1": "Anyone can change names in DNS zones of the domain", "A-DnsZoneUpdate2": "Anyone can change names in some DNS zones" },
    description: "The zones accept updates without a sign-in. Someone can point the name of a server to their own computer.",
    recommendation: "Set the zones to accept only secure updates.",
    cwe: 306,
  },
  {
    titles: { "A-DnsZoneAUCreateChild": "Every user can add names to DNS" },
    description: "By default, every user can add a name that isn't there yet. That helps to catch traffic meant for a computer that is gone, or for a wildcard.",
    recommendation: "Give the right to add names only to the accounts that need it, such as DHCP servers.",
    cwe: 732,
  },
  {
    titles: { "A-DnsZoneTransfert": "DNS zones can be copied" },
    description: "The zones can be fetched in one go, which gives a list of the servers and computers in the network.",
    recommendation: "Allow zone transfers only to the DNS servers that need them.",
    cwe: 200,
  },
  {
    titles: { "S-WSUS-HTTP": "Updates are fetched without encryption", "S-WSUS-UserProxy": "Updates can go through a proxy that the user sets", "S-WSUS-NoPinning": "The certificate of the update server isn't pinned" },
    description: "Someone in between can offer computers an update of their own, which is installed with full rights.",
    recommendation: "Use https for the update server (WSUS), pin its certificate, and don't let updates use the proxy of the user.",
    cwe: 319,
  },
  // ── Without an account ──
  {
    titles: { "A-NullSession": "Information about the domain can be read without an account", "A-DsHeuristicsAnonymous": "The directory can be read without an account", "A-DsHeuristicsAllowAnonNSPI": "The address book can be read without an account", "A-AnonymousAuthorizedGPO": "A policy gives access without an account", "A-PreWin2000Anonymous": "Compatibility with Windows 2000 gives access without an account", "A-RootDseAnonBinding": "Domain controllers accept LDAP without an account" },
    description: "Someone on the network can get names of users, groups or settings without signing in. That is where guessing passwords starts.",
    recommendation: "Remove the setting that gives access to anonymous users, and take “Anonymous Logon” and “Everyone” out of the group Pre-Windows 2000 Compatible Access.",
    cwe: 306,
  },
  {
    titles: { "A-PreWin2000Other": "The group for compatibility with Windows 2000 has extra members", "A-PreWin2000AuthenticatedUsers": "Every user can read the whole directory through an old group" },
    description: "Members of Pre-Windows 2000 Compatible Access can read more about users and groups than others.",
    recommendation: "Empty the group, after checking that no old system needs it.",
    cwe: 732,
  },
  {
    titles: { "A-Guest": "The guest account is turned on" },
    description: "Anyone can use the account without a password, and nobody can tell who it was.",
    recommendation: "Turn off the guest account.",
    cwe: 284,
  },
  {
    titles: { "A-NoNetSessionHardening": "Every user can see who is signed in where" },
    description: "Users can ask a server who is connected to it. Attackers use that to find the computers where administrators work.",
    recommendation: "Limit who can list sessions on domain controllers and file servers.",
    cwe: 200,
  },
  // ── Certificates ──
  {
    titles: { "A-CertTempCustomSubject": "Users can get a certificate in the name of somebody else", "A-CertTempAnyone": "Everyone can change certificate templates", "A-CertTempAnyPurpose": "Certificates can be used for any purpose", "A-CertTempAgent": "Users can ask for certificates on behalf of others", "A-CertTempNoSecurity": "Certificates don't say which account asked for them" },
    description: "A template of the certificate authority lets ordinary users get a certificate that works as a sign-in for another account, such as a domain administrator.",
    recommendation: "Remove templates that nobody uses. On the others, don't let the requester choose the subject, limit who can enrol and who can change the template, and require approval where that isn't possible.",
    cwe: 269,
  },
  {
    titles: { "A-CertEnrollHttp": "Certificates can be asked for over http", "A-CertEnrollChannelBinding": "The page for certificates accepts sign-ins that were passed on" },
    description: "Someone can pass on the sign-in of a computer, such as a domain controller, to the page for certificates and get a certificate in its name.",
    recommendation: "Turn off web enrolment if nobody uses it. Otherwise use only https and turn on Extended Protection for Authentication.",
    cwe: 294,
    references: ["https://support.microsoft.com/kb/5005413"],
  },
  {
    titles: {
      "A-CertROCA": "Certificates have keys that can be calculated (ROCA)", "A-CertWeakRsaComponent": "Certificates have a weak RSA exponent", "A-CertWeakDSA": "Certificates use DSA", "A-WeakRSARootCert": "Certificates have a key of less than 1024 bits", "A-WeakRSARootCert2": "Certificates have a key of less than 2048 bits",
      "A-MD2RootCert": "Root certificates use MD2", "A-MD4RootCert": "Root certificates use MD4", "A-MD5RootCert": "Root certificates use MD5", "A-SHA0RootCert": "Root certificates use SHA-0", "A-SHA1RootCert": "Root certificates use SHA-1",
      "A-MD2IntermediateCert": "Intermediate certificates use MD2", "A-MD4IntermediateCert": "Intermediate certificates use MD4", "A-MD5IntermediateCert": "Intermediate certificates use MD5", "A-SHA0IntermediateCert": "Intermediate certificates use SHA-0", "A-SHA1IntermediateCert": "Intermediate certificates use SHA-1",
    },
    description: "Policies make computers trust certificates with keys or signatures that are too weak. Someone who breaks one can make certificates that every computer in the domain trusts.",
    recommendation: "Remove the certificates from the policies, or replace them with new ones that use SHA-256 and at least RSA 3072 or an elliptic curve.",
    cwe: 326,
  },
  // ── Administrators ──
  {
    titles: { "P-AdminNum": "Too many administrators", "P-Inactive": "Administrator accounts that nobody uses", "P-ServiceDomainAdmin": "Service accounts are domain administrators" },
    description: "Each account with high privileges is a way to take over the domain. The fewer there are, the easier it is to protect them.",
    recommendation: "Remove everyone who doesn't need it every day, turn off accounts that nobody uses, and give services only the rights they need.",
    cwe: 250,
  },
  {
    titles: { "P-AdminLogin": "The built-in administrator account is in use" },
    description: "The account Administrator was used recently. It is shared, so nobody can tell who did what, and it can't be locked out.",
    recommendation: "Keep it for emergencies, with a long password in a safe place, and let each administrator use an account of their own.",
  },
  {
    titles: { "P-AdminPwdTooOld": "Administrators have old passwords" },
    description: "Some accounts with high privileges have had the same password for more than three years.",
    recommendation: "Change the passwords, and set a rule for how old they can be.",
    cwe: 262,
  },
  {
    titles: { "P-Delegated": "Administrators can be impersonated by other servers", "P-ProtectedUsers": "Administrators aren't in the group Protected Users", "A-ProtectedUsers": "The domain has no group Protected Users" },
    description: "A server that is trusted for delegation can act as users who sign in to it. For an administrator that must never be possible, and old sign-in methods shouldn't be either.",
    recommendation: "Set “Account is sensitive and cannot be delegated” on administrators and put them in the group Protected Users. Test with one account first.",
    cwe: 269,
  },
  {
    titles: { "P-LogonDenied": "Administrators can sign in on ordinary computers", "P-LoginDCEveryone": "Everyone can sign in on domain controllers", "P-PrivilegeEveryone": "Everyone has dangerous privileges on computers", "P-TrustedCredManAccessPrivilege": "Accounts can read saved passwords of others", "A-MembershipEveryone": "A policy makes everyone a member of a local group" },
    description: "Policies give more rights on computers than people need. An attacker on one computer can then get to the passwords of administrators, or straight to a server.",
    recommendation: "Go through “User rights assignment” and the local groups in the policies. Let administrators of the domain sign in only on domain controllers and on computers made for that.",
    cwe: 269,
  },
  {
    titles: { "P-SchemaAdmin": "The group Schema Admins has members", "P-OperatorsEmpty": "Operator groups have members", "P-DNSAdmin": "The group DnsAdmins has members" },
    description: "Members of these groups can get full control of the domain, although their names don't say so.",
    recommendation: "Empty the groups. Add somebody only for as long as a task takes, and delegate daily tasks with rights of their own.",
    cwe: 250,
  },
  {
    titles: { "P-AdminEmailOn": "Administrators have a mailbox" },
    description: "Someone who reads mail with an administrator account can be fooled into running something with all its rights.",
    recommendation: "Use separate accounts for mail and for administration.",
    cwe: 250,
  },
  {
    titles: { "A-AdminSDHolder": "Former administrators still have special protection" },
    description: "Accounts are marked as administrators without being one now. They were removed, or somebody gave an account high privileges for a short time.",
    recommendation: "Find out what each account was used for. Then clear adminCount and let the account inherit permissions again.",
    cwe: 269,
  },
  // ── Who can change what ──
  {
    titles: { "P-UnconstrainedDelegation": "Servers can act as any user who signs in to them", "P-DelegationDCt2a4d": "An account can act as anyone on domain controllers (with protocol transition)", "P-DelegationDCa2d2": "An account can act as others on domain controllers", "P-DelegationDCsourcedeleg": "Accounts are trusted for delegation on domain controllers", "T-TGTDelegation": "Kerberos tickets can be delegated across a trust" },
    description: "Delegation lets a server act as its users on other servers. Whoever takes over such a server can wait for an administrator, or make one come, and get their rights.",
    recommendation: "Remove delegation that nobody needs. Change the rest to constrained delegation to named services, and never to a domain controller.",
    cwe: 269,
  },
  {
    titles: { "P-ControlPathIndirectEveryone": "Every user can get to an administrator account in some steps", "P-ControlPathIndirectMany": "Too many accounts can get to an administrator account in some steps", "P-DelegationEveryone": "Every user can change objects in the directory", "P-DangerousExtendedRight": "Dangerous rights are delegated in the directory", "P-UnkownDelegation": "Rights are delegated to accounts that no longer exist", "P-DNSDelegation": "Rights on the DNS servers are delegated", "P-DelegationKeyAdmin": "Key Admins have too many rights after an upgrade", "P-DCOwner": "Domain controllers have the wrong owner", "P-DisplaySpecifier": "The directory starts scripts from outside SYSVOL" },
    description: "Permissions in the directory let accounts change others that have more rights than themselves. In one or more steps that can end with control of the domain.",
    recommendation: "Remove the permissions that the evidence lists, and check with a new health check that no path is left. Set Domain Admins as the owner of domain controllers.",
    cwe: 732,
  },
  {
    titles: { "P-ExchangePrivEsc": "Exchange can take over the domain", "P-ExchangeAdminSDHolder": "Exchange changed the protection of administrators" },
    description: "Exchange got rights on the domain itself when it was installed. Whoever takes over an Exchange server can use them.",
    recommendation: "Install the current update of Exchange, run its preparation of the directory again, and remove what is left of the permissions.",
    cwe: 269,
  },
  {
    titles: { "P-DsHeuristicsAdminSDExMask": "Protection is turned off for some administrator groups", "P-DsHeuristicsDoListObject": "Permissions to list objects are set in a special way", "A-DsHeuristicsDoNotVerifyUniqueness": "Names of users and services can be used twice", "A-DsHeuristicsLDAPSecurity": "Protection against changes over LDAP isn't turned on (CVE-2021-42291)" },
    description: "The setting dsHeuristics of the forest differs from what is safe. It changes how the directory protects itself.",
    recommendation: "Find out why it was changed, and set it back if nobody knows.",
    cwe: 1188,
  },
  {
    titles: { "P-DelegationGPOData": "Users can change files of group policies", "P-DelegationLoginScript": "Users can change login scripts", "P-DelegationFileDeployed": "Users can change files that policies install", "T-ScriptOutOfDomain": "Login scripts come from another domain", "T-FileDeployedOutOfDomain": "Files that policies install come from another domain" },
    description: "Whoever can change these files decides what other people's computers run, often with full rights.",
    recommendation: "Keep the files in SYSVOL or on a server of the same domain, and let only administrators change them.",
    cwe: 732,
  },
  {
    titles: { "P-RODCRevealOnDemand": "Passwords of administrators may be stored on read-only domain controllers", "P-RODCAdminRevealed": "Passwords of administrators are stored on read-only domain controllers", "P-RODCNeverReveal": "Administrators aren't kept off read-only domain controllers", "P-RODCAllowedGroup": "The group for storing passwords on read-only domain controllers has members", "P-RODCDeniedGroup": "The group that keeps passwords off read-only domain controllers was changed", "P-RODCSYSVOLWrite": "Read-only domain controllers can change SYSVOL", "P-RODCKrbtgtOrphan": "Keys of read-only domain controllers that are gone" },
    description: "A read-only domain controller stands where it is less safe. It should never have the passwords of administrators, and nothing it has should be of use elsewhere.",
    recommendation: "Set the password replication policy so that administrators are always denied, change the passwords that were stored, and remove what is left of old read-only domain controllers.",
    cwe: 522,
  },
  // ── Old and forgotten ──
  {
    titles: { "S-DC-2000": "Domain controllers run Windows 2000", "S-DC-2003": "Domain controllers run Windows Server 2003", "S-DC-2008": "Domain controllers run Windows Server 2008", "S-DC-2012": "Domain controllers run Windows Server 2012", "S-OS-2000": "Computers run Windows 2000", "S-OS-2003": "Computers run Windows Server 2003", "S-OS-2008": "Computers run Windows Server 2008", "S-OS-2012": "Computers run Windows Server 2012", "S-OS-NT": "Computers run Windows NT", "S-OS-XP": "Computers run Windows XP", "S-OS-Vista": "Computers run Windows Vista", "S-OS-Win7": "Computers run Windows 7", "S-OS-Win8": "Computers run Windows 8", "S-OS-W10": "Computers run a version of Windows 10 or 11 that no longer gets updates" },
    description: "These versions of Windows no longer get security updates, unless somebody pays for longer support. New weaknesses in them stay open.",
    recommendation: "Upgrade or replace the computers. Until then, keep them on a network of their own with only the connections they need.",
    cwe: 1104,
  },
  {
    titles: { "S-DC-NotUpdated": "Domain controllers miss updates" },
    description: "Some domain controllers haven't been restarted for a long time, so updates that need a restart aren't in place.",
    recommendation: "Install the updates and restart the domain controllers every month, one after the other.",
    cwe: 1104,
  },
  {
    titles: { "S-Vuln-MS14-068": "Every user can become a domain administrator (MS14-068)" },
    description: "A domain controller misses the update for CVE-2014-6324. Any user can make a Kerberos ticket that says they are a domain administrator.",
    recommendation: "Install the update on every domain controller now, and look for signs that it was used.",
    cwe: 347,
    references: ["https://www.cve.org/CVERecord?id=CVE-2014-6324"],
  },
  {
    titles: { "S-Vuln-MS17_010": "Domain controllers can be taken over without an account (MS17-010)" },
    description: "A domain controller misses the update for the weakness in SMB 1 that EternalBlue and WannaCry use. Anyone who can reach it can run code on it.",
    recommendation: "Install the update on every domain controller now, turn off SMB 1, and look for signs that it was used.",
    references: ["https://www.cve.org/CVERecord?id=CVE-2017-0144"],
  },
  {
    titles: { "S-Inactive": "Many user accounts aren't used", "S-C-Inactive": "Many computer accounts aren't used", "S-DC-Inactive": "Domain controllers that no longer answer", "T-Inactive": "Trusts that aren't used" },
    description: "Accounts that nobody uses aren't missed when somebody else does. They also hide what is really there.",
    recommendation: "Turn off what hasn't been used for six months, and delete it after a while. Do it regularly.",
  },
  {
    titles: { "S-ADRegistration": "Every user can add computers to the domain", "S-ADRegistrationSchema": "Every user can add special objects through the schema" },
    description: "By default, each user can add ten computers. Several attacks start with a computer account that the attacker controls.",
    recommendation: "Set ms-DS-MachineAccountQuota to 0, and let only a named group add computers. Fix the schema classes that the evidence lists.",
    cwe: 1188,
  },
  {
    titles: { "S-SIDHistory": "Accounts carry rights from an old domain", "T-SIDHistorySameDomain": "Accounts carry rights of others in the same domain", "T-SIDHistoryDangerous": "Accounts carry dangerous rights in SID history", "T-SIDHistoryUnknownDomain": "Accounts carry rights from a domain that no longer exists" },
    description: "SID history gives an account the rights of an account in another domain, for use while moving users. It is also a good place to hide a back door.",
    recommendation: "Move the permissions to the new accounts, and clear SID history. When it points to the same domain, find out who put it there.",
    cwe: 269,
  },
  {
    titles: { "S-PrimaryGroup": "Users have hidden memberships of groups", "S-C-PrimaryGroup": "Computers have hidden memberships of groups" },
    description: "The primary group of these accounts isn't the usual one. Such a membership doesn't show up in the list of members of the group.",
    recommendation: "Set the primary group back to Domain Users or Domain Computers, and add the account to other groups the normal way.",
    cwe: 269,
  },
  {
    titles: { "S-FunctionalLevel1": "The domain or forest runs at a very old functional level", "S-FunctionalLevel3": "The domain or forest runs at an old functional level", "S-FunctionalLevel4": "The domain or forest doesn't run at the newest functional level" },
    description: "The functional level decides which protections the domain has. The older it is, the more are missing.",
    recommendation: "Raise the functional level of the domain and the forest when every domain controller is new enough.",
  },
  {
    titles: { "S-DC-SubnetMissing": "Domain controllers are in networks that aren't declared", "S-DCRegistration": "Domain controllers aren't registered the right way", "S-Duplicate": "Duplicate accounts are in the domain", "A-NTFRSOnSysvol": "SYSVOL is copied with an old method" },
    description: "The directory isn't in order. That makes faults more likely, and makes it harder to see what doesn't belong there.",
    recommendation: "Correct the entries that the evidence lists. For a domain controller that is registered wrongly, make sure first that it is really yours.",
  },
  {
    titles: { "S-DefenderASR": "Rules against attacks in Defender aren't set", "S-FolderOptions": "Script files open when somebody clicks them", "S-FirewallScript": "Script programs can reach the internet", "S-TerminalServicesGPO": "Remote sessions stay open without an end", "S-JavaSchema": "The schema can hold Java objects" },
    description: "A setting that makes attacks through mail and downloads harder is missing in the policies.",
    recommendation: "Set it with a policy, after a test with a small group.",
    cwe: 1188,
  },
  // ── Trusts ──
  {
    titles: { "T-SIDFiltering": "A trust lets the other domain act as anyone here" },
    description: "SID filtering is off for a trust. An administrator of the other domain can make themselves an administrator of this one.",
    recommendation: "Turn on SID filtering (quarantine) for the trust, after moving permissions that depend on SID history.",
    cwe: 269,
  },
  {
    titles: { "T-Downlevel": "A trust works the way Windows NT 4 did" },
    description: "The trust uses old methods without modern protection.",
    recommendation: "Remove the trust, or make a new one between current domains.",
    cwe: 327,
  },
  {
    titles: { "T-AzureADSSO": "The key for single sign-on to Microsoft 365 is never changed" },
    description: "The password of the computer account AZUREADSSOACC signs people in to the cloud. Someone who gets it can sign in as anyone.",
    recommendation: "Change the key every 30 days with the script from Microsoft, or turn off seamless single sign-on if nobody needs it.",
    cwe: 262,
  },
  // ── Being ready ──
  {
    titles: { "A-BackupMetadata": "The domain hasn't been backed up for a while", "A-NotEnoughDC": "Too few domain controllers", "P-RecycleBin": "The recycle bin of the directory is off", "P-UnprotectedOU": "Folders of the directory aren't protected from being deleted", "P-RecoveryModeUnprotected": "Recovery mode doesn't ask for a password" },
    description: "If something is deleted or encrypted, the domain may take long to bring back, or can't be.",
    recommendation: "Back up at least two domain controllers in a way that Microsoft supports, keep a copy offline, and practise restoring it. Turn on the recycle bin and the protection against deleting.",
  },
  {
    titles: { "A-AuditDC": "Domain controllers don't log what matters", "A-AuditPowershell": "PowerShell isn't logged" },
    description: "Without these logs, an attack isn't noticed, and nobody can tell afterwards what happened.",
    recommendation: "Set the advanced audit policy that the evidence lists on the domain controllers, turn on PowerShell script block logging, and send the logs somewhere else.",
    cwe: 778,
  },
  {
    titles: { "A-NoServicePolicy": "There is no password policy of its own for service accounts" },
    description: "Service accounts follow the same rules as people, although nobody has to remember their passwords.",
    recommendation: "Make a policy with at least 20 characters for service accounts, or use group managed service accounts.",
    cwe: 521,
  },
];

const BY_RULE = new Map(ADVICE.flatMap(({ titles, ...advice }) => Object.entries(titles).map(([id, title]) => [id, { title, ...advice }] as const)));

export const adviceFor = (rule: string): About | undefined => BY_RULE.get(rule);

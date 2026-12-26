// Pages that more than one finding points at.

const LEARN = "https://learn.microsoft.com/en-us";
export const attack = (technique: string) => `https://attack.mitre.org/techniques/${technique.replace(".", "/")}/`;

export const GMSA = `${LEARN}/windows-server/security/group-managed-service-accounts/group-managed-service-accounts-overview`;
export const PROTECTED_USERS = `${LEARN}/windows-server/security/credentials-protection-and-management/protected-users-security-group`;
export const ACCESS_MODEL = `${LEARN}/security/privileged-access-workstations/privileged-access-access-model`;
export const SECURING_AD = `${LEARN}/windows-server/identity/ad-ds/plan/security-best-practices/best-practices-for-securing-active-directory`;
export const PROTECTED_GROUPS = `${LEARN}/windows-server/identity/ad-ds/plan/security-best-practices/appendix-c--protected-accounts-and-groups-in-active-directory`;
export const ACCOUNT_FLAGS = `${LEARN}/troubleshoot/windows-server/active-directory/useraccountcontrol-manipulate-account-properties`;
export const DELEGATION = `${LEARN}/windows-server/security/kerberos/kerberos-constrained-delegation-overview`;
export const LAPS = `${LEARN}/windows-server/identity/laps/laps-overview`;
export const TEMPLATES = `${LEARN}/windows-server/identity/ad-cs/certificate-template-concepts`;
export const MAPPING_UPDATE = "https://support.microsoft.com/en-us/topic/kb5014754-certificate-based-authentication-changes-on-windows-domain-controllers-ad2c23b0-15d8-4340-a468-4d4f3b188f16";
export const RELAY_UPDATE = "https://support.microsoft.com/en-us/topic/kb5005413-mitigating-ntlm-relay-attacks-on-active-directory-certificate-services-ad-cs-3612b773-4043-4aa9-b23d-b87910cd3429";
export const CERTIFIED = "https://specterops.io/blog/2021/06/17/certified-pre-owned/";
export const learn = (path: string) => `${LEARN}/${path}`;

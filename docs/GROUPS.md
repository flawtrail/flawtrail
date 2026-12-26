# Groups, and who fixes a finding

Whoever owns a system is seldom the one who fixes it. An owner can ask others to, one by
one or as a group, and those people see the finding without seeing anything else.

| | Sees | Can |
|---|---|---|
| **Owner** of a system | Every finding released on it | Say who fixes it, ask for a retest, accept the risk, add technical people |
| **Technical** on a system | Every finding released on it | Say who fixes it, work on the fix, ask for a retest |
| **Fixer** of a finding | That finding | The same, for that finding |

A role still decides what somebody may do at all. **Developer** is made for people who fix
things: they can do all of this except accept a risk. A *Viewer* who is asked
to fix something can only read it, and the app says so when you choose them.

None of them sees drafts, internal comments, internal evidence, or a finding before it is
released. A comment that is *shared with owners and fixers* is read by all three.

## Ask somebody to fix it

Open the finding. **Ask someone to fix it** takes a person or a group, and **Add another**
the next one, up to 30. Everybody who was asked gets an email, if they want those. An open
finding is then in progress.

## Bring people to your own system

An owner opens the system and presses **Add somebody** under *Owners*. That makes a person
or a group *Technical* there. Who owns the system stays up to whoever manages the systems,
and so does making an account for somebody who has none.

## Make a group

**Settings → Groups → New group**, for whoever manages people. Give it a name that the
owners recognise, such as *Portal developers*, and add who is in it. A group can then be
owner or technical on a system, and fix findings, like a person can. Whoever joins it later
sees the same, and whoever leaves it no longer does.

A group belongs to your own organisation or to
[one customer](CUSTOMERS.md), and that can't change afterwards. A group never opens a door
that is closed to the person: a colleague who works for some customers only gets nothing of
another customer through a group. All your colleagues can see what your own groups are
called, so leave the names of customers out of those.

## Let your directory say who is in it

If people sign in with Microsoft Entra ID or another OpenID Connect service, a group here
can follow one there. Then nobody has to keep two lists.

1. **Settings → Sign-in**: turn on **Read which groups people are in** for that service.
2. **Settings → Groups → New group**: choose the service under *Who says who is in it*, and
   fill in which group it is there.

| Service | Which group | What it needs |
|---|---|---|
| **Microsoft Entra ID** | Its *Object ID*, from the Entra admin centre | Nothing more: the permission `User.Read`, which signing in needs anyway. Groups inside the group count too |
| **OpenID Connect** (Keycloak, Okta, Authentik …) | The name, path or ID that the service sends | A claim with a list of groups, in the ID token or the user information. It is called `groups` unless you say something else, such as `realm_access.roles`. Some services send it only for an extra scope |

An on-premises Active Directory works through what it signs in with, like Entra ID (with
Entra Connect), AD FS or Keycloak.

What to know about it:

- **It is read when somebody signs in** with that service. Whoever is taken out of the group
  there keeps what it gave them here until they sign in again, at most twelve hours later
  unless you allow longer sessions. Must it be at once? Turn off their account under
  **Settings → People**.
- Somebody who hasn't signed in since you turned it on isn't in the group yet, and can't be
  asked by way of it. Those who signed in with a password or a passkey keep the groups from
  their last time with the service.
- Whoever decides who is in the group there also decides who sees those findings here.
- It only fills groups. It makes no accounts, and gives nobody a role.
- Groups that follow a service can't be changed by hand, and those you fill by hand are left
  alone.
- When the service doesn't answer, or says there are too many groups to list, nothing
  changes.
- Microsoft is read only when sign-in is limited to one tenant. With *common* or
  *organizations*, anybody's directory could say what it likes.

The audit log has every change, also when somebody *got other groups when signing in*.

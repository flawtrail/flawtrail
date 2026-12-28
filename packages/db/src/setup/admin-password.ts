// `pnpm admin:password [email] [--turn-on-passwords] [--remove-second-step]`:
// the way back in when nobody can sign in any more. Gives someone a new
// one-time password, signs them out everywhere, disconnects their apps and
// revokes their own API keys. Only for whoever runs the server.
import { parseArgs } from "node:util";
import { getPrisma } from "../client";
import { commandLine } from "../command";
import { hashPassword } from "../password";
import { loadEnv, run } from "./cli";
import { SetupError } from "./error";
import { boxed, oneTimePassword } from "./password";

loadEnv();
const prisma = getPrisma();

await run(prisma, async () => {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { "turn-on-passwords": { type: "boolean", default: false }, "remove-second-step": { type: "boolean", default: false } } });
  const email = positionals[0]?.trim().toLowerCase();
  const people = await prisma.user.findMany({
    where: { kind: "human", ...(email ? { email } : { isActive: true, role: { key: "admin" } }) },
    select: { id: true, email: true, name: true, isActive: true, totpSince: true },
    orderBy: { createdAt: "asc" },
  });
  if (!people.length) throw new SetupError(email ? `Nobody has the address ${email}.` : `There is no active administrator. Say whose password it is: ${commandLine("admin:password name@example.com")}`);
  if (people.length > 1) throw new SetupError(`There are several administrators. Choose one:\n${people.map((p) => `  ${commandLine(`admin:password ${p.email}`)}`).join("\n")}`);
  const person = people[0]!;
  if (!person.isActive) throw new SetupError(`${person.email} is deactivated, so a password wouldn't let them in. An administrator can turn the account back on.`);

  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  const passwordsOff = org?.passwordLogin === false;
  if (passwordsOff && !values["turn-on-passwords"]) {
    throw new SetupError(`Password sign-in is turned off in Settings → Sign-in. To turn it on as well, run this again with --turn-on-passwords.`);
  }
  // The password alone doesn't let someone with a second step in. Taking that
  // away is a choice of its own: they may have lost only the password.
  const removing = !!person.totpSince && values["remove-second-step"];
  const secondStep = removing
    ? [`The second step is gone. ${org?.twoFactorRequired ? "Flawtrail asks you to set up a new one." : "You can set up a new one under Your account."}`]
    : person.totpSince
      ? ["You also need a code from your authenticator app, or a recovery code.", "Without either, run this again with --remove-second-step."]
      : [];
  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);
  await prisma.$transaction([
    prisma.user.update({ where: { id: person.id }, data: { passwordHash, passwordOnce: true, ...(removing && { totpSecret: "", totpSince: null, totpStep: null }) } }),
    prisma.userSession.deleteMany({ where: { userId: person.id } }),
    prisma.agentConnection.updateMany({ where: { userId: person.id, endedAt: null }, data: { endedAt: new Date(), endedBy: "admin" } }),
    prisma.agentConnectionToken.deleteMany({ where: { connection: { userId: person.id } } }),
    prisma.apiToken.updateMany({ where: { userId: person.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ...(passwordsOff ? [prisma.orgSettings.update({ where: { id: "org" }, data: { passwordLogin: true } })] : []),
    ...(removing
      ? [
          prisma.recoveryCode.deleteMany({ where: { userId: person.id } }),
          prisma.activityEvent.create({ data: { action: "removed_second_step", entityType: "user", entityId: person.id, metadata: { name: person.name, server: true } } }),
        ]
      : []),
    prisma.activityEvent.create({ data: { action: "made_password", entityType: "user", entityId: person.id, metadata: { name: person.name, server: true, ...(passwordsOff && { passwordLogin: true }) } } }),
  ]);
  console.log(`\n${boxed([`New one-time password for ${person.email}:`, "", password, "", "It works until you choose your own, right after signing in.", ...secondStep, ...(passwordsOff ? ["Password sign-in is on again (Settings → Sign-in)."] : [])])}\n`);
});

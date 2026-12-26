import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { encryptSecret, prisma } from "@flawtrail/db";

/** What this sign-in service says about whoever comes. Can be changed between two sign-ins. */
export interface SaidAbout {
  id: string;
  name: string;
  email: string;
  /** More that it says, like the groups they are in. */
  claims?: Record<string, unknown>;
}

/** A sign-in service that lets everybody in as one person, set up in the app until `stop`. */
export async function singleSignOn(p: SaidAbout, settings: { groupSync?: boolean; groupsClaim?: string } = {}) {
  const state = { refuse: false, person: p };
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    const json = (o: object) => (res.setHeader("content-type", "application/json"), res.end(JSON.stringify(o)));
    const at = `http://localhost:${(server.address() as AddressInfo).port}`;
    if (url.pathname.endsWith("/openid-configuration")) return json({ authorization_endpoint: `${at}/authorize`, token_endpoint: `${at}/token`, userinfo_endpoint: `${at}/userinfo` });
    if (url.pathname === "/token") return json({ access_token: "x", token_type: "Bearer" });
    if (url.pathname === "/userinfo") return json({ sub: state.person.id, email: state.person.email, email_verified: true, name: state.person.name, ...state.person.claims });
    const back = new URL(url.searchParams.get("redirect_uri")!);
    back.searchParams.set("state", url.searchParams.get("state")!);
    back.searchParams.set(state.refuse ? "error" : "code", state.refuse ? "access_denied" : "abc");
    res.writeHead(302, { location: back.href }).end();
  });
  await new Promise<void>((done) => server.listen(0, "localhost", done));
  const before = await prisma.authProvider.findUnique({ where: { id: "oidc" } });
  const data = { type: "oidc", label: "Test sign-on", enabled: true, clientId: "flawtrail", clientSecret: encryptSecret("secret"), issuer: `http://localhost:${(server.address() as AddressInfo).port}`, groupSync: false, groupsClaim: "", ...settings };
  await prisma.authProvider.upsert({ where: { id: "oidc" }, update: data, create: { id: "oidc", ...data } });
  return Object.assign(state, {
    async stop() {
      server.close();
      if (before) await prisma.authProvider.update({ where: { id: "oidc" }, data: before });
      else await prisma.authProvider.delete({ where: { id: "oidc" } });
    },
  });
}

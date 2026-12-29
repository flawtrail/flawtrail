import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { DEMO_PEOPLE } from "@flawtrail/core";
import { show } from "../show";

// The app before and while someone signs in, in the looks an organisation can give it.
const meta: Meta = { title: "App/Sign-in" };
export default meta;

export const SignInFrame = {
  ...show(`
    <SignInFrame title="Sign in" description="Use the address you were invited with.">
      <form class="mt-6 flex flex-col gap-4" @submit.prevent>
        <TextField label="Email" type="email" model-value="ingrid@nordlys-energi.example" />
        <TextField label="Password" type="password" model-value="not a password" />
        <ErrorText>That address and password don't belong together.</ErrorText>
        <Button type="submit" variant="primary" size="md" class="h-11 w-full text-base" icon-right="arrow-right">Sign in</Button>
      </form>
    </SignInFrame>`),
  parameters: { layout: "fullscreen" },
};

/** The way into a public demo. */
export const DemoPeople = {
  ...show(`<div @submit.prevent><DemoPeople :people="DEMO_PEOPLE" :every="30" next="/" /></div>`, () => ({ DEMO_PEOPLE })),
  parameters: { layout: "fullscreen" },
};

/** Above everything in a public demo. */
export const DemoBar = { ...show(`<DemoBar />`), parameters: { layout: "fullscreen" } };

export const AppLogo = show(`<div class="flex items-center gap-12"><AppLogo /><AppLogo large /></div>`);

/** `tint` gives it the accent colour, as when the organisation has one of its own. */
export const FjordLandscape = show(`<div class="grid max-w-3xl gap-6"><FjordLandscape class="w-full rounded-xl" /><FjordLandscape tint class="w-full rounded-xl" /></div>`);

export const RecoveryCodes = show(`<div class="max-w-md"><RecoveryCodes :codes="['4f7k-9d2m-x3qa', 'p8wz-1c6t-hn5e', 'b3ry-7g4u-k2sv', 'm9xj-5e8f-w1dc', 'q6ta-2n7p-z4gh', 'c1vs-8k3r-y5mb']" /></div>`);

/** Something people see once. A long address is cut off, a password is shown `whole`. */
export const SecretToCopy = show(
  `<div class="grid max-w-md gap-3"><SecretToCopy label="Address" value="https://reports.nordlys.example/shared#k3Jd0vQm8yXw2RrT5uZaBcDeFgHiJkLmNoPqRsTuVwX" /><SecretToCopy label="Password for the link" value="k7mq-3xwp-h9dt" whole /></div>`,
);

export const SecondStepScan = show(
  `<div class="max-w-sm"><SecondStepScan v-model="code" secret="JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" address="otpauth://totp/Flawtrail:ingrid%40nordlys-energi.example?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Flawtrail" /></div>`,
  () => ({ code: ref("") }),
);

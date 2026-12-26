import type { Meta } from "@storybook/vue3-vite";
import { toast } from "@flawtrail/ui";
import { show } from "../show";

// What the app says to someone: something to know, something that went wrong,
// something on its way, nothing there yet.
const meta: Meta = { title: "UI/Messages" };
export default meta;

export const Notice = show(`
  <div class="grid max-w-xl gap-4">
    <Notice>No person has read this version, it only passed the automatic checks.</Notice>
    <Notice icon="shield-alert">This version asks for more than version 1.2.0 did. What is new is marked below.</Notice>
    <Notice size="md">The list of themes couldn't be read. <a href="#" class="font-medium text-accent underline">Check the address</a></Notice>
    <Notice tone="danger" icon="circle-alert" size="md">Plugins can't run: the plugin host at plugins.internal.nordlys-energi.example doesn't answer. Nothing of theirs is shown until it does, and what they were doing is tried again after that.</Notice>
  </div>`);

export const ErrorText = show(`
  <div class="grid max-w-sm gap-4">
    <ErrorText>That code isn't right. Try the next one the app shows.</ErrorText>
    <ErrorText>https://git.nordlys-energi.example/security/plugins/a-repository-with-a-long-name-and-no-spaces.git can't be reached.</ErrorText>
  </div>`);

export const LoadingText = show(`<LoadingText>Reading the plugin…</LoadingText>`);

export const Spinner = show(`<div class="flex items-center gap-4 text-muted"><Spinner :size="11" /><Spinner /><Spinner :size="20" /><Spinner :size="28" class="text-accent" /></div>`);

export const EmptyState = show(`
  <div class="grid gap-6">
    <EmptyState icon="crosshair" title="No findings yet" description="Write one up, start from a template or import a scan."><Button variant="primary" icon="plus">New finding</Button></EmptyState>
    <div class="rounded-lg border border-line"><EmptyState icon="search" title="No themes match" compact /></div>
  </div>`);

export const Toaster = show(
  `<div class="flex gap-2"><Button @click="ok">Success</Button><Button @click="err">Error</Button><Button @click="undo">With action</Button><Toaster /></div>`,
  () => ({
    ok: () => toast.success("Published", { description: "Version 3 is now the published version." }),
    err: () => toast.error("Couldn’t generate the PDF", { description: "The renderer timed out. Try again." }),
    undo: () => toast.info("AI rewrite applied", { action: { label: "Undo", onClick: () => toast.info("Reverted") } }),
  }),
);

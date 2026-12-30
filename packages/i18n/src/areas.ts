// The areas the texts are split in, each a file in every language. A page loads only
// those it uses. A new one gets a line in both lists here.

import type account from "../../../locales/en/account.json";
import type activity from "../../../locales/en/activity.json";
import type admin from "../../../locales/en/admin.json";
import type app from "../../../locales/en/app.json";
import type emails from "../../../locales/en/emails.json";
import type engagements from "../../../locales/en/engagements.json";
import type errors from "../../../locales/en/errors.json";
import type findings from "../../../locales/en/findings.json";
import type home from "../../../locales/en/home.json";
import type inbox from "../../../locales/en/inbox.json";
import type insights from "../../../locales/en/insights.json";
import type inventory from "../../../locales/en/inventory.json";
import type library from "../../../locales/en/library.json";
import type people from "../../../locales/en/people.json";
import type plugins from "../../../locales/en/plugins.json";
import type reports from "../../../locales/en/reports.json";
import type settings from "../../../locales/en/settings.json";
import type signin from "../../../locales/en/signin.json";
import type systems from "../../../locales/en/systems.json";
import type terms from "../../../locales/en/terms.json";
import type themes from "../../../locales/en/themes.json";
import type ui from "../../../locales/en/ui.json";
import type writing from "../../../locales/en/writing.json";

export interface AreaTexts {
  account: typeof account;
  activity: typeof activity;
  admin: typeof admin;
  app: typeof app;
  emails: typeof emails;
  engagements: typeof engagements;
  errors: typeof errors;
  findings: typeof findings;
  home: typeof home;
  inbox: typeof inbox;
  insights: typeof insights;
  inventory: typeof inventory;
  library: typeof library;
  people: typeof people;
  plugins: typeof plugins;
  reports: typeof reports;
  settings: typeof settings;
  signin: typeof signin;
  systems: typeof systems;
  terms: typeof terms;
  themes: typeof themes;
  ui: typeof ui;
  writing: typeof writing;
}
export type Area = keyof AreaTexts;

/** What each is about. */
export const AREAS: Record<Area, string> = {
  account: "Your account and what belongs to it",
  activity: "What people did, in the feeds and the audit log",
  admin: "What an administrator sets up: the organisation, signing in, AI, email, webhooks, agents, backups",
  app: "The frame around every page: the menu, common buttons, times",
  emails: "Emails",
  engagements: "Engagements: the list, the overview, scope, checklists, attack paths",
  errors: "What the server answers when something can't be done",
  findings: "Findings and their evidence, retests and discussion",
  home: "The home page and its widgets",
  inbox: "The inbox, and requests for a pentest",
  insights: "Insights",
  inventory: "The asset inventory: networks, hosts, domains and services",
  library: "The library: templates, checklists, snippets, components, fields",
  people: "People, groups, roles and consultancies",
  plugins: "Plugins",
  reports: "The fixed texts in reports and letters",
  settings: "The menu of the settings, and what is for everybody there",
  signin: "Signing in",
  systems: "Systems, customers and their owners",
  terms: "Words with a fixed meaning: severities, statuses, roles",
  themes: "Report themes and the themes' editor",
  ui: "The controls: date pickers, windows, lists",
  writing: "Writing a report: the editor, comments, history, files",
};

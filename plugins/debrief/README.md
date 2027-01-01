# Debrief

Open **Debrief** in an engagement. Choose **Executive** for impact or **Technical** for remediation and finding references. The first preview uses released findings, excluding false positives. Pending findings come first, ordered by severity and then CVSS. The action plan shows up to three priorities. Zero released findings does not establish that an engagement is free of issues.

## Prepare and present

- Click or tap a title, description or bullet to edit it. Press Enter or leave the field to finish. Escape cancels the field edit. Each audience has its own text.
- Add, duplicate, move or remove slides. Both audiences share the slide order and design. A duplicate is an independent copy.
- Choose **Design** to preview Orbit, Lagoon, Ember or Graphite. Adjust the accent, cover colour, typeface and customer label. Upload a PNG, JPEG or WebP logo up to 6 MB. The editor scales the image locally and embeds a small PNG.
- **Apply design** changes the draft. **Save** writes a version for this engagement. On a linked engagement, customer managers can also choose **Set customer default** to save this design for new presentations. Existing decks keep their design. Use **Use customer default** to apply the latest branding to one of them.
- **Refresh** saves pending edits, then updates linked fields from released findings. Your text, order and removals survive refresh. When the lead finding changes, an edited slide stays as an independent copy. Reset a generated slide to use its source text again for the selected audience.
- **History** shows the current version and up to 30 earlier versions. Preview a version before restoring it. Restore adds a new version. If someone saves ahead of you, download your draft before reloading.
- **Present** hides the editor. Use arrow keys, the slide controls or a swipe. Press Escape or Close to return.

Private speaker notes autosave separately for each person and engagement. They follow the slide across audiences and stay outside deck history, presentation mode, downloads and agent responses. A different lead finding hides the previous finding's note. Edits to notes from two windows can overwrite one another.

Download `slides.md` to take a snapshot for Slidev. Treat the file as customer data. It uses Slidev’s default theme with the deck's colours, embedded branding and local font choices. The Flawtrail typeface falls back to the system font outside the app. The in-app player parses the same Markdown with Slidev and renders fixed layouts inside Flawtrail’s sandbox. No external service or executable user templates are required.

## MCP

Enable the plugin's agent tools. Pass the engagement ID in `engagement`. The optional `audience` is `executive` (default) or `technical`.

- `debrief_outline` returns slide IDs, text, counts, design settings and the current revision. Unsaved decks start at revision 0.
- `debrief_markdown` returns the Slidev file as text.
- `debrief_history` lists available revisions with authors and timestamps.
- `debrief_edit` requires a write-enabled token with findings write access and the exact current `revision`. Each call saves one operation. If a write conflicts, read the outline again and review the changes before retrying.

For example, after reading revision 3, update the executive opening with this tool input.

```json
{
  "engagement": "<engagement-id>",
  "revision": 3,
  "op": "edit",
  "audience": "executive",
  "slide": "opening",
  "title": "Customer portal review"
}
```

Operations include `edit`, `add`, `duplicate`, `move` (one-based `position`), `remove`, `reset`, `brand`, `refresh` and `restore` (earlier `version`). Agents can style the engagement's deck. Logo uploads and customer defaults are managed in the app. Save a branded deck in the app first if the agent should start with the customer's defaults.

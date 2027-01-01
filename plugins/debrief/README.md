# Debrief

Open **Debrief** on an engagement. Switch between Executive and Technical, review the live summary and click Present. Use the arrow keys or swipe to navigate, and Escape or Close to return. Refresh rebuilds both versions.

The summary counts released findings except false positives. Pending findings come first, ordered by severity then CVSS. The key finding highlights impact for an executive audience and remediation for a technical audience. The plan shows up to three outstanding priorities. A zero count describes the available released findings, never a clean bill of health.

Speaker notes belong to the signed-in person and engagement in plugin storage. They follow the slide across audience changes. Only the presenter sees them in the editor. A changed lead finding hides its predecessor's note. Saving from two windows can replace a previous edit. Notes never enter a presentation, download or agent response.

Download slides.md to take a snapshot for Slidev. The file uses the default theme and contains customer data. The embedded player parses the same Markdown with Slidev and renders a fixed set of layouts inside Flawtrail’s sandbox. It loads no external resources and runs no user-provided template code.

## MCP

Enable agent tools for this plugin. Both are read-only and respect access to the engagement. Pass the engagement ID in `engagement` and optionally an `audience` of `executive` or `technical`.

- `debrief_outline` returns sections, text, counts and the engagement link.
- `debrief_markdown` returns the Slidev file as text.

No separate Slidev server, credentials or external hosting are required.

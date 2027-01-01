# Whiteboards

Install and enable this plugin in **Settings → Plugins**. Open **Whiteboards** from the sidebar, an engagement, a finding or a customer. Your installation serves the Excalidraw editor and fonts. No account or external drawing service is needed.

The plugin includes its own React editor, Excalidraw, styles, drawing fonts and four symbol libraries. For CJK characters it uses fonts installed on your device. The editor runs in a sandboxed frame. Flawtrail checks access to each document, its history and the names of records you can link.

![Customer, engagement and finding diagrams](screenshots/boards.png)

- Keep reusable diagrams at the customer level. Team members with access to the customer can see them. Use an engagement or finding for test-specific notes.
- Copy a board to an engagement for that customer to work on it independently.
- Add images, import an Excalidraw file or use the networking, AWS, Azure and Kubernetes symbols. Select a shape to link it to a record.
- Open a board together to see changes as they save. Use version history to return to an earlier drawing.
- Insert a snapshot into a report. Editing the source later leaves that picture intact until you explicitly replace it.

![The Excalidraw editor and shape library](screenshots/editor.png)

## Saving and sharing

Flawtrail saves changes after a short pause. Open editors check for changes every few seconds and reconcile concurrent edits using Excalidraw. Imported files can be up to 16 MiB. A saved board can contain up to 10,000 elements and 20 MiB of scene data, including PNG, JPEG, GIF and WebP images. External embeds and links are excluded. Export a file to keep a separate copy.

Version history keeps up to 30 checkpoints, including the previous drawing when you restore a version. To use a diagram in a report, place the cursor in a section and choose **More report actions → Insert whiteboard**. Review the preview and confirm. Select the figure later to open the source or refresh the snapshot.

Disabling the plugin keeps the boards. Uninstalling deletes its boards and history. Report pictures remain part of their reports.

## Agent tools

With agent access enabled, `whiteboards_list_boards` lists boards saved directly on an engagement. `whiteboards_finding_boards` lists boards on one finding. Both return IDs, titles, revisions and links. The tools cannot read drawing contents, download images or change boards.

## Building from source

From the repository root, run `pnpm --filter @flawtrail/whiteboards pack:plugin`. This writes `plugins/whiteboards/dist/whiteboards.flawtrail-plugin.json` with the same local fonts as the official package. Use a Flawtrail build with browser application and document collection support.

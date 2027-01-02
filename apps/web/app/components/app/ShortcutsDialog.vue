<script setup lang="ts">
import { Dialog, Kbd, Switch } from "@flawtrail/ui";

const open = useState("shortcuts-open", () => false);
const singleKeys = useSingleKeys();
const { can } = useMe();
const assets = can("inventory.view") || can("inventory.view_all");
const groups = [
  {
    title: $t("app.shortcuts.everywhere"),
    items: [
      ["Mod+K", $t("app.shortcuts.search")],
      ["Mod+\\", $t("app.shortcuts.sidebar")],
      ["G then H", $t("app.shortcuts.home")],
      ["G then E", $t("app.shortcuts.engagements")],
      ["G then F", $t("app.shortcuts.findings")],
      ["G then N", $t("app.shortcuts.inbox")],
      ["G then R", $t("app.shortcuts.retests")],
      ["G then S", $t("app.shortcuts.systems")],
      ...(assets ? [["G then A", $t("app.shortcuts.inventory")]] : []),
      ["G then I", $t("app.shortcuts.insights")],
      ["G then L", $t("app.shortcuts.library")],
      ["?", $t("app.shortcuts.list")],
    ],
  },
  {
    title: $t("app.menu.findings"),
    items: [
      ["J", $t("app.shortcuts.next")],
      ["K", $t("app.shortcuts.previous")],
      ["Enter", $t("app.shortcuts.open")],
      ["C", $t("app.shortcuts.newFinding")],
      ["A", $t("app.shortcuts.accept")],
      ["D", $t("app.shortcuts.dismiss")],
      ["M", $t("app.shortcuts.merge")],
      ["[", $t("app.shortcuts.previousFinding")],
      ["]", $t("app.shortcuts.nextFinding")],
      ["E", $t("app.shortcuts.editTitle")],
      ["Mod+Enter", $t("app.shortcuts.sendToQa")],
    ],
  },
  ...(assets
    ? [{
        title: $t("app.menu.inventory"),
        items: [
          ["/", $t("app.shortcuts.searchAssets")],
          ...(can("inventory.review") ? [["X", $t("app.shortcuts.tick")], ["A", $t("app.shortcuts.acceptChange")], ["D", $t("app.shortcuts.keepOrDismiss")]] : []),
        ],
      }]
    : []),
  {
    title: $t("app.shortcuts.writing"),
    items: [
      ["/", $t("app.shortcuts.insert")],
      ["{{", $t("app.shortcuts.insertComponent")],
      ["Mod+B", $t("app.shortcuts.bold")],
      ["Mod+I", $t("app.shortcuts.italic")],
      ["Mod+K", $t("app.shortcuts.link")],
      ["Mod+Alt+1", $t("app.shortcuts.heading")],
      ["Mod+Alt+M", $t("app.shortcuts.comment")],
      ["Alt+F10", $t("app.shortcuts.toolbar")],
      ["Mod+J", $t("app.shortcuts.askAi")],
      ["F7", $t("app.shortcuts.spelling")],
      ["Mod+Z", $t("app.shortcuts.undo")],
      ["Mod+Shift+Z", $t("app.shortcuts.redo")],
      ["Escape then Tab", $t("app.shortcuts.leaveCode")], // stays English: names of keys, as the ones above
    ],
  },
  {
    title: $t("app.shortcuts.picture"),
    items: [
      ["B", $t("app.shortcuts.blackOut")],
      ["L", $t("app.shortcuts.blur")],
      ["R", $t("app.shortcuts.box")],
      ["A", $t("app.shortcuts.arrow")],
      ["C", $t("app.shortcuts.crop")],
      ["V", $t("app.shortcuts.select")],
      ["Enter", $t("app.shortcuts.addMark")],
      ["Shift+ArrowDown", $t("app.shortcuts.larger")],
      ["0", $t("app.shortcuts.wholePicture")],
      ["1", $t("app.shortcuts.actualSize")],
      ["Mod+Enter", $t("app.common.save")],
    ],
  },
];
</script>

<template>
  <Dialog v-model:open="open" :title="$t('app.shortcuts.title')" size="xl">
    <Switch v-model="singleKeys" :label="$t('app.shortcuts.single')" :help="$t('app.shortcuts.singleAbout')" class="mb-6 border-b border-line pb-5" />
    <div class="grid gap-8 sm:grid-cols-3">
      <section v-for="g in groups" :key="g.title">
        <h3 class="mb-2 text-xs font-semibold text-muted">{{ g.title }}</h3>
        <dl class="flex flex-col gap-2">
          <div v-for="[k, label] in g.items" :key="k" class="flex items-center justify-between gap-3 text-sm">
            <dt class="text-ink-2">{{ label }}</dt>
            <dd><Kbd :shortcut="k!" /></dd>
          </div>
        </dl>
      </section>
    </div>
  </Dialog>
</template>

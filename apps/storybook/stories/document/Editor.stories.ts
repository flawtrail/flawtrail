import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { computed, ref, shallowRef } from "vue";
import { SAMPLE_META, SAMPLE_REPORT_DATA, argDefault, build, type DocNode } from "@flawtrail/core";
import { ComponentInspector as ComponentInspectorPanel, ComponentPropsForm as PropsForm, FigureInspector as FigureInspectorPanel, RowsEditor as Rows, FlawtrailEditor, provideEditorEnv, useSelectedNode } from "@flawtrail/editor";
import { BUILTIN_COMPONENTS, createRenderContext } from "@flawtrail/renderer";

// The editor by itself: what someone writes stays in the story. The toolbar
// over a selection, the one of a table and the menus after "/" and "{{" are
// parts of it. Select a word, click in the table or type to see them.
const meta: Meta = { title: "Document/Editor" };
export default meta;

const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="360"><rect width="900" height="360" fill="#e8eef2"/><rect width="900" height="44" fill="#1f3a4a"/><text x="24" y="29" font-family="sans-serif" font-size="17" fill="#fff">portal.nordlys-energi.example/invoices/1042</text><text x="60" y="130" font-family="sans-serif" font-size="24" fill="#1f3a4a">Invoice 1042</text><text x="60" y="175" font-family="sans-serif" font-size="18" fill="#4a5a64">Kari Eksempel, Eksempelveien 1, 0123 Oslo</text></svg>')}`;
const chart = BUILTIN_COMPONENTS.find((c) => c.name === "chart")!;

const FINDING: DocNode = build.doc(
  build.h(2, "Any customer can read every invoice"),
  build.p("A signed-in customer can download the invoices of every other customer by ", build.b("changing a number in the address"), ". The portal checks that someone is signed in, but not whose invoice it is."),
  build.callout("warning", "The same mistake is in the older mobile interface."),
  build.figure({ src: PICTURE, caption: "The invoice of another customer", alt: "An invoice page with the name of another customer" }),
  build.table([["Address", "Answer"], ["/invoices/1041", "Our own invoice"], ["/invoices/1042", "The invoice of another customer"]]),
  build.cmp("severity-summary", {}),
  build.p("We recommend that the server compares the owner of the invoice with the customer who asks."),
);

/** An editor with the environment it needs above it, and beside it what goes with the selected block. */
function editing(props: Record<string, unknown>, select?: string): StoryObj {
  return {
    render: () => ({
      components: { FlawtrailEditor, ComponentInspectorPanel, FigureInspectorPanel },
      setup() {
        provideEditorEnv({
          components: ref(BUILTIN_COMPONENTS),
          renderCtx: computed(() => createRenderContext({ meta: SAMPLE_META, components: BUILTIN_COMPONENTS, report: SAMPLE_REPORT_DATA, mode: "editor" })),
          snippets: ref([{ id: "s1", name: "How we rate severity", description: "For the ratings chapter", content: build.doc(build.p("We rate each finding by how easily it can be used and what it affects.")) }]),
          assetUrl: () => PICTURE,
          upload: async (file) => ({ assetId: "picture", src: URL.createObjectURL(file) }),
        });
        const editor = shallowRef();
        const selected = useSelectedNode(editor);
        function ready(e: { state: { doc: { descendants: (f: (n: { type: { name: string } }, pos: number) => void) => void } }; commands: { setNodeSelection: (pos: number) => void } }) {
          editor.value = e;
          e.state.doc.descendants((n, pos) => void (n.type.name === select && e.commands.setNodeSelection(pos)));
        }
        return { props, editor, selected, ready };
      },
      template: `
        <div class="flex items-start gap-6">
          <div class="min-w-0 flex-1 rounded-lg border border-line bg-panel p-6"><FlawtrailEditor v-bind="props" @ready="ready" /></div>
          <aside v-if="editor && selected && ['componentBlock', 'figure'].includes(selected.type)" class="w-72 shrink-0 rounded-md border border-line bg-panel">
            <FigureInspectorPanel v-if="selected.type === 'figure'" :editor="editor" :node="selected" />
            <ComponentInspectorPanel v-else :editor="editor" :node="selected" />
          </aside>
        </div>`,
    }),
  };
}

export const Editor = editing({ content: FINDING, label: "Finding", compact: true });
export const Empty = editing({ content: build.doc(build.p()), label: "Description", compact: true, placeholder: "What is wrong, and where" });
export const ReadOnly = editing({ content: FINDING, label: "Finding", compact: true, editable: false });
export const ComponentInspector = editing({ content: build.doc(build.p("Findings per year:"), build.cmp("chart", Object.fromEntries(chart.args.map((a) => [a.key, argDefault(a)])))), label: "Section", compact: true }, "componentBlock");
export const FigureInspector = editing({ content: FINDING, label: "Finding", compact: true }, "figure");

/** The settings of a component from its list of arguments, as in the inspector and where someone builds a component. */
export const ComponentPropsForm: StoryObj = {
  render: () => ({
    components: { PropsForm },
    setup: () => ({ args: chart.args, values: ref<Record<string, unknown>>({ title: "Findings per year" }) }),
    template: `<div class="w-80 rounded-md border border-line bg-panel p-4"><PropsForm :args="args" :props="values" @update="(p) => (values = p)" /></div>`,
  }),
};

export const RowsEditor: StoryObj = {
  render: () => ({
    components: { Rows },
    setup: () => ({
      columns: [{ key: "system", label: "System", kind: "text", width: 1.4 }, { key: "open", label: "Open", kind: "number", width: 0.6 }, { key: "date", label: "Tested", kind: "date" }, { key: "color", label: "Colour", kind: "color", width: 0.8 }],
      rows: ref([{ system: "Customer portal", open: 7, date: "2026-11-20", color: "#1f5a6e" }, { system: "Payments API", open: 5, date: "2026-10-02", color: "#d9952f" }, { system: "SCADA historian", open: null, date: "", color: "" }]),
    }),
    template: `<div class="max-w-xl"><Rows v-model="rows" :columns="columns" label="Systems" /></div>`,
  }),
};

import { EventEmitter, type Memento } from "vscode";

const KEY = "flawtrail.reports";

/** The report that a theme is shown with: a made-up one, or a file that somebody chose. Remembered for the open folder. */
export class Reports {
  readonly #state: Memento;
  readonly #changed = new EventEmitter<string>();
  readonly onDidChange = this.#changed.event;

  constructor(state: Memento) {
    this.#state = state;
  }

  get #all(): Record<string, string> {
    return this.#state.get(KEY, {});
  }

  of(theme: string): string | undefined {
    return this.#all[theme];
  }

  /** As the kit is told. */
  args(theme: string): string[] {
    const file = this.of(theme);
    return file ? [`--report=${file}`] : [];
  }

  async choose(theme: string, file: string | undefined): Promise<void> {
    if (file === this.of(theme)) return;
    const { [theme]: _, ...others } = this.#all;
    await this.#state.update(KEY, file ? { ...others, [theme]: file } : others);
    this.#changed.fire(theme);
  }

  dispose(): void {
    this.#changed.dispose();
  }
}

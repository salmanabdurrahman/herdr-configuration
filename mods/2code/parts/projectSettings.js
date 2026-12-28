// Edits the project terminal startup script without rewriting unrelated settings.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { props, theme, readTextFile, writeTextFile, closeOverlay } from "herdr";
import * as fs from "fs/promises";
import { t } from "../lib/i18n.js";
import { button, icon } from "../lib/ui.js";

const lines = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const SCRIPTS = [["init_script", "initScript", "initScriptDesc"]];

async function load(path) {
  const text = await readTextFile(path).catch(() => null);
  if (text === null) return { text: null, data: {} };
  try {
    const data = JSON.parse(text);
    return { text, data: data && typeof data === "object" && !Array.isArray(data) ? data : {} };
  } catch (e) {
    return { text, data: {}, error: String(e?.message ?? e) };
  }
}

async function ensureFolder(path) {
  const dir = path.replace(/[\\/][^\\/]*$/, "");
  await fs.mkdir(dir, { recursive: true });
}

export class ProjectSettings {
  init(p, cx) {
    this.p = p;
    this.remote = Boolean(p.machine);
    this.files = {}; // scope -> { path, text, data, error }
    this.scripts = {};
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const projectPath = `${p.path}/2code.json`;
        this.files.project = { path: projectPath, ...(this.remote ? { text: null, data: {} } : await load(projectPath)) };
        for (const [key] of SCRIPTS) {
          const v = this.files.project.data[key];
          this.scripts[key] = TextareaState.new({ value: Array.isArray(v) ? v.join("\n") : "", rows: 3 });
        }
      } finally { this.loading = false; cx.notify(); }
    });
  }

  close() {
    for (const s of Object.values(this.scripts ?? {})) s?.release();
  }

  async write(scope, data) {
    const f = this.files[scope];
    const text = JSON.stringify(data, null, 2) + "\n";
    if (text === f.text) return;
    // Don't create a 2code.json that would say nothing.
    if (f.text === null && Object.values(data).every((v) => Array.isArray(v) && !v.length)) return;
    if (f.text === null) await ensureFolder(f.path);
    await writeTextFile(f.path, text, f.text);
    f.text = text;
  }

  save(cx) {
    if (this.saving || this.remote) return;
    if (this.files.project.error) {
      this.error = this.files.project.error;
      cx.notify();
      return;
    }
    this.saving = true; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        const data = { ...this.files.project.data };
        for (const [key] of SCRIPTS) data[key] = lines(this.scripts[key].value());
        await this.write("project", data);
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = t("saveFailed", { error: String(e?.message ?? e) });
      } finally { this.saving = false; cx.notify(); }
    });
  }

  field(th, child, { mono = false } = {}) {
    return div().w_full().px(10).rounded(6).border_1().border_color(th.input).bg(th.background).cursor_text()
      .when(mono, (el) => el.font_family("JetBrains Mono"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(child);
  }

  scriptsTab(th) {
    if (this.remote) return [div().text_color(th.dim).child(t("remoteReadOnly"))];
    return SCRIPTS.map(([key, title, desc]) => v_flex().gap(4)
      .child(div().font_semibold().child(t(title)))
      .child(div().text_size(12).text_color(th.dim).child(t(desc)))
      .child(this.field(th, Textarea.new(this.scripts[key]).py(6).text_size(12).text_color(th.foreground), { mono: true })));
  }

  render() {
    const th = theme();
    const file = this.files.project;
    const error = file?.error ? t("configInvalid", { path: file.path, error: file.error }) : null;
    return v_flex().size_full().bg(th.popover).text_color(th.foreground).text_size(13)
      .child(h_flex().px(18).pt(16).pb(10).gap(8).items_center()
        .child(icon("settings", 16).text_color(th.muted))
        .child(div().text_size(15).font_semibold().child(t("projectSettingsTitle", { name: this.p.name ?? "" }))))
      .child(v_flex().id("settings-body").flex_1().min_h(0).p(18).gap(14).overflow_y_scrollbar()
        .when(this.loading, (el) => el.child(div().text_color(th.dim).child("…")))
        .when(!this.loading, (el) => el.children(this.scriptsTab(th)))
        .when(Boolean(error), (el) => el.child(div().text_size(12).text_color(th.ansi1).child(error))))
      .child(h_flex().px(18).py(12).gap(8).items_center().border_t(1).border_color(th.border)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(th.ansi1).child(this.error ?? ""))
        .child(button("cancel", th, t("cancel"), () => closeOverlay(props().overlay)))
        .child(button("save", th, this.saving ? t("saving") : t("save"), (_e, cx) => this.save(cx), { primary: true, disabled: this.loading || this.saving || this.remote })));
  }
}

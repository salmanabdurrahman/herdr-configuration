// A file in its own tab, like 2code's file viewer: an editor with syntax
// highlighting and save (cmd-s / ctrl-s), unsaved dot, reload when the file
// changes on disk (or a choice when there are unsaved edits), a recovery copy
// while unsaved (Herdr can close a tab without asking), markdown edit / split /
// preview, and images. Uses Herdr's own Editor (no CodeMirror: there's no web
// view); files on other machines open read-only (writeTextFile is local).
import { div, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView, Scrollbar } from "gpui-base";
import { theme, settings, shared, focused, readTextFile, writeTextFile, appHome, run, window } from "herdr";
import * as fs from "fs/promises";
import { t } from "../lib/i18n.js";
import { fileIcon } from "../lib/fileIcons.js";
import { editorTab, editorRequest, takeEditorRequest, fileKey, setDirty } from "../lib/editor.js";
import { isImage, imageSize, fit } from "../lib/changes.js";
import { button, alpha } from "../lib/ui.js";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", jsonc: "json", json5: "json", svelte: "html", vue: "html", htm: "html", zsh: "bash", sh: "bash", yml: "yaml", py: "python", rb: "ruby", rs: "rust", md: "markdown", mdx: "markdown" };
const MARKDOWN = /\.(md|mdx|markdown)$/i;
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

export class EditorPart {
  static COMMANDS = ["save"];

  command(name, cx) {
    if (name === "save" && this.tab && focused()?.tab === this.tab) this.save(cx);
  }

  init(p, cx) {
    this.path = p.path; this.on = p.on ?? null; this.root = p.root ?? null;
    this.token = p.token;
    this.id = this.token ?? hash(fileKey(this.path, this.on));
    this.kind = "loading"; // text | markdown | image | binary | missing | error
    this.mode = localStorage.getItem("mdMode") ?? "split";
    this.readonly = Boolean(this.on);
    this.state = null; this.saved = null; this.dirty = false; this.banner = null;
    this.tab = null;
    this.recoveryDir = `${appHome()}/mods/2code/.cache/recovery`;
    this.recoveryKey = fileKey(this.path, this.on);
    this.recoveryPrefix = `${hash(this.recoveryKey)}-`;
    this.recovery = `${this.recoveryDir}/${this.token ? this.recoveryPrefix : ""}${this.id}.txt`;
    this.recovered = null;
    this.recoveryTask = Promise.resolve();
    cx.spawn(async (cx) => { await this.load(cx); });
    cx.timer.every(3000, (cx) => { if (window()?.visible !== false) this.poll(cx); });
    cx.timer.every(1500, () => { this.keepRecovery(); });
    cx.timer.every(100, (cx) => { this.handleRequest(cx); });
  }

  async load(cx) {
    try {
      if (isImage(this.path) && !this.on) {
        const ext = this.path.split(".").pop(), viewDir = `${appHome()}/mods/2code/.cache/view`, rel = `mods/2code/.cache/view/${this.id}.${ext}`;
        await fs.mkdir(viewDir, { recursive: true });
        await fs.writeFile(`${appHome()}/${rel}`, await fs.readFile(this.path));
        this.pruneViewCache(viewDir, `${this.id}.${ext}`);
        this.image = { rel, size: await imageSize(rel) };
        this.kind = "image";
        return;
      }
      const text = await readTextFile(this.path, { on: this.on });
      if (text === null) { this.kind = "missing"; return; }
      if (text.includes("\0")) { this.kind = "binary"; return; }
      this.saved = text;
      this.makeState(text);
      this.kind = MARKDOWN.test(this.path) ? "markdown" : "text";
      if (!this.readonly) {
        const recovery = await this.readRecovery(text);
        if (recovery && this.state?.value() === text) this.banner = { kind: "recover", ...recovery };
      }
    } catch (e) {
      this.kind = "error"; this.error = String(e?.message ?? e);
    } finally { cx.notify(); }
  }

  async readRecovery(saved) {
    const read = async (path) => {
      const raw = await fs.readFile(path, "utf8").catch(() => null);
      if (raw === null) return null;
      if (!this.token) return raw !== saved ? { path, text: raw } : null;
      try {
        const draft = JSON.parse(raw);
        return draft?.key === this.recoveryKey && typeof draft.text === "string" && draft.text !== saved
          ? { path, text: draft.text } : null;
      } catch { return null; }
    };
    const own = await read(this.recovery);
    if (own || !this.token) return own;
    const previous = await fs.readFile(`${this.recoveryDir}/${this.id}.txt`, "utf8").catch(() => null);
    if (previous !== null && previous !== saved) return { path: `${this.recoveryDir}/${this.id}.txt`, text: previous };
    // A reopened tab has a new token. Offer an abandoned draft only when
    // there is one unambiguous candidate, never a draft owned by a live tab.
    const names = await fs.readdir(this.recoveryDir).catch(() => []);
    const drafts = [];
    for (const name of names) {
      if (!name.startsWith(this.recoveryPrefix) || !name.endsWith(".txt")) continue;
      const token = name.slice(this.recoveryPrefix.length, -4);
      if (token === this.token || editorTab(token)) continue;
      const draft = await read(`${this.recoveryDir}/${name}`);
      if (draft && !editorTab(token)) drafts.push(draft);
      if (drafts.length > 1) return null;
    }
    return drafts[0] ?? null;
  }

  pruneViewCache(dir, keepName) {
    fs.readdir(dir).then((names) => {
      const old = names.filter((n) => n !== keepName);
      if (old.length <= 30) return;
      for (const n of old.slice(0, old.length - 30)) fs.unlink(`${dir}/${n}`).catch(() => {});
    }).catch(() => {});
  }

  makeState(text) {
    const th = theme(), ext = this.path.includes(".") ? this.path.split(".").pop().toLowerCase() : "txt";
    this.state = EditorState.new({
      language: LANG[ext] ?? ext, value: text, readonly: this.readonly,
      font_family: settings().font_family, font_size: 13,
      syntax: { keyword: th.ansi5, string: th.ansi2, comment: th.dim, function: th.ansi4, type: th.ansi3, number: th.ansi1, constant: th.ansi6 },
    });
    this.state.on("change", (_e, cx) => this.changed(cx));
  }

  changed(cx) {
    const dirty = this.state.value() !== this.saved;
    if (dirty !== this.dirty) { this.dirty = dirty; setDirty(this.tab, dirty); cx.notify(); }
    else if (this.kind === "markdown" && this.mode !== "edit") cx.notify();
  }

  // While unsaved, a copy lives in the mod's cache; it goes once saved or discarded.
  keepRecovery() {
    if (this.readonly || !this.state) return;
    const text = this.dirty ? this.state.value() : null;
    if (text === this.recovered) return;
    this.recovered = text;
    if (text === null) this.queueRecovery(() => fs.unlink(this.recovery));
    else this.queueRecovery(() => this.writeRecovery(text));
  }

  queueRecovery(work) {
    this.recoveryTask = this.recoveryTask.then(work).catch(() => {});
    return this.recoveryTask;
  }

  async writeRecovery(text) {
    const source = this.recoverySource;
    await fs.mkdir(this.recoveryDir, { recursive: true });
    await fs.writeFile(this.recovery, this.token ? JSON.stringify({ key: this.recoveryKey, text }) : text);
    if (source && source !== this.recovery && source === this.recoverySource) {
      this.recoverySource = null;
      await fs.unlink(source).catch(() => {});
    }
  }

  markSaved(text) {
    this.saved = text; this.dirty = false; this.banner = null;
    setDirty(this.tab, false);
    this.recovered = null;
    const source = this.recoverySource;
    this.recoverySource = null;
    this.queueRecovery(async () => {
      await fs.unlink(this.recovery).catch(() => {});
      if (source && source !== this.recovery) await fs.unlink(source).catch(() => {});
    });
  }

  save(cx, then) {
    if (this.readonly || !this.state || this.saving) return;
    if (!this.dirty) { then?.(); return; }
    const text = this.state.value();
    this.saving = true; cx.notify();
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(this.path, text, this.saved);
        if (!this.state) return;
        if (this.state.value() === text) {
          this.markSaved(text);
          then?.();
        } else {
          this.saved = text;
          this.banner = null;
          this.changed(cx);
          this.keepRecovery();
        }
      } catch { this.banner = { kind: "conflict" }; }
      finally { this.saving = false; cx.notify(); }
    });
  }

  // Changed on disk: take it when nothing's unsaved, else ask.
  poll(cx) {
    if (!this.state || this.polling || this.saving) return;
    this.polling = true;
    cx.spawn(async (cx) => {
      try {
        const disk = await readTextFile(this.path, { on: this.on }).catch(() => undefined);
        if (!this.state || this.saving || disk === undefined || disk === null || disk === this.saved || this.banner?.kind === "changed") return;
        if (!this.dirty) { this.saved = disk; this.state.set_value(disk); }
        else this.banner = { kind: "changed", disk };
        cx.notify();
      } finally { this.polling = false; }
    });
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      const disk = await readTextFile(this.path, { on: this.on }).catch(() => null);
      if (disk === null) return;
      this.state.set_value(disk); this.markSaved(disk);
      cx.notify();
    });
  }

  // Apply close intents from a timer callback, outside the render phase.
  handleRequest(cx) {
    const tab = editorTab(this.token);
    if (!tab) return;
    if (tab !== this.tab) {
      this.tab = tab;
      setDirty(tab, this.dirty);
    }
    const req = editorRequest(tab, this.token);
    if (!req || this.saving || !this.state || !takeEditorRequest(tab, this.token, req)) return;
    const close = () => {
      if (editorTab(this.token) !== tab) return;
      if (req.pane) run("pane.close", { pane: req.pane });
      else run("tab.close", { id: tab, confirmed: true });
    };
    if (req.action === "save-close") this.save(cx, close);
    else if (req.action === "discard-close") {
      this.state.set_value(this.saved ?? "");
      this.markSaved(this.saved ?? "");
      close();
    }
  }

  async close() {
    const text = this.dirty && this.state && !this.readonly ? this.state.value() : null;
    this.state?.release();
    this.state = null;
    if (text !== null) await this.queueRecovery(() => this.writeRecovery(text));
  }

  bannerRow(th) {
    const b = this.banner;
    if (!b) return null;
    const row = (text, actions) => h_flex().px(12).py(8).gap(8).items_center().bg(alpha(th.blocked, "22")).border_b(1).border_color(th.border).text_size(12.5)
      .child(div().flex_1().min_w(0).child(text)).children(actions);
    if (b.kind === "recover") return row(t("recoverBanner"), [
      button("recover-no", th, t("discard"), (_e, cx) => { this.banner = null; fs.unlink(b.path).catch(() => {}); cx.notify(); }),
      button("recover-yes", th, t("restore"), (_e, cx) => {
        if (this.dirty) return;
        this.state.set_value(b.text); this.recoverySource = b.path; this.banner = null; cx.notify();
      }, { primary: true })]);
    if (b.kind === "changed") return row(t("changedOnDisk"), [
      button("keep-mine", th, t("keepMine"), (_e, cx) => { this.saved = b.disk; this.banner = null; cx.notify(); }),
      button("reload", th, t("reload"), (_e, cx) => this.reload(cx), { primary: true })]);
    return row(t("saveConflict"), [
      button("reload", th, t("reload"), (_e, cx) => this.reload(cx)),
      button("overwrite", th, t("overwrite"), (_e, cx) => cx.spawn(async (cx) => {
        const disk = await readTextFile(this.path, { on: this.on }).catch(() => null);
        if (disk !== null) this.saved = disk;
        this.banner = null; this.save(cx);
      }), { primary: true })]);
  }

  body(th) {
    const code = () => Editor.new(this.state).id(`ed-${this.id}`).absolute().inset_0();
    const preview = () => div().absolute().inset_0()
      .child(v_flex().id(`md-${this.id}`).absolute().inset_0().overflow_y_scroll()
        .child(div().flex_none().p(20).child(TextView.markdown(`mdv-${this.id}`, this.state.value()).selectable().on_link_click((url, cx) => {
          if (/^https?:\/\//i.test(url)) cx.open_url(url);
        }))))
      .child(Scrollbar.vertical(`md-${this.id}`).absolute().inset_0());
    const box = (child) => div().flex_1().min_w(0).min_h(0).relative().child(child);
    if (this.kind === "text") return box(code());
    if (this.kind === "markdown") {
      if (this.mode === "edit") return box(code());
      if (this.mode === "preview") return box(preview());
      // h_flex centers its children; the halves hold only absolute children, so give them the height.
      return h_flex().flex_1().min_h(0).child(box(code()).h_full()).child(div().w(1).h_full().bg(th.border)).child(box(preview()).h_full());
    }
    if (this.kind === "image") {
      const zoom = settings().zoom;
      // Size events use window pixels; fit() takes the same logical sizes as the builders.
      const width = (this.imageViewport?.width ?? 0) / zoom;
      const height = (this.imageViewport?.height ?? 0) / zoom;
      const caption = Boolean(this.image.size && height >= 48);
      const s = fit(this.image.size, Math.max(1, Math.floor(width - 16)), Math.max(1, Math.floor(height - (caption ? 32 : 16))));
      return div().id(`image-preview-${this.id}`).flex_1().min_w(0).min_h(0).flex().items_center().justify_center().bg(th.background)
        .on_size_change((size, cx) => { this.imageViewport = size; cx.notify(); })
        .when(width > 0 && height > 0, (el) => el.child(v_flex().gap(8).min_w(0).max_w(width).items_center()
          .child(image(this.image.rel).w(s.w).h(s.h))
          .when(caption, (body) => body.child(div().w_full().text_center().truncate().text_size(11).text_color(th.dim).child(`${this.image.size.w} × ${this.image.size.h}`)))));
    }
    const note = { loading: t("fileLoading"), binary: t("fileBinary"), missing: t("fileGone"), error: `${t("fileUnreadable")} ${this.error ?? ""}` }[this.kind];
    return div().flex_1().p(20).text_color(th.dim).child(note ?? "");
  }

  render(cx) {
    const th = theme();
    shared("2code.locale");
    const rel = this.root && this.path.startsWith(this.root + "/") ? this.path.slice(this.root.length + 1) : this.path;
    const seg = (mode, label) => div().id(`m-${mode}`).h(24).px(9).flex().items_center().rounded(5).cursor_pointer().text_size(12)
      .bg(this.mode === mode ? th.background : th.raised).text_color(this.mode === mode ? th.foreground : th.dim)
      .on_click((_e, cx) => { this.mode = mode; localStorage.setItem("mdMode", mode); cx.notify(); }).child(label);
    return v_flex().id(`editor-${this.id}`).size_full().min_h(0).bg(th.background).text_color(th.foreground).text_size(13)
      .child(h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(1).border_color(th.border)
        .child(image(fileIcon(this.path, false, false, settings().dark)).size(15).flex_none())
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(th.muted).child(rel))
        .when(this.dirty, (el) => el.child(div().size(7).rounded(4).bg(th.foreground).flex_none()))
        .when(this.readonly && Boolean(this.state), (el) => el.child(div().text_size(11).text_color(th.dim).child(t("readOnly"))))
        .when(this.kind === "markdown", (el) => el.child(h_flex().p(2).gap(2).rounded(6).bg(th.raised)
          .child(seg("edit", t("mdEdit"))).child(seg("split", t("mdSplit"))).child(seg("preview", t("mdPreview")))))
        .when(Boolean(this.state) && !this.readonly, (el) => el.child(button("save", th, this.saving ? t("saving") : t("save"), (_e, cx) => this.save(cx), { disabled: !this.dirty || this.saving }))))
      .when(Boolean(this.banner), (el) => el.child(this.bannerRow(th)))
      .child(this.body(th));
  }
}

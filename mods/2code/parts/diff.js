// Read-only Changes and History, with unified/split diffs and local review notes.
import { div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { props, theme, settings, shared, setShared, appHome, openOverlay, closeOverlay } from "herdr";
import { t } from "../lib/i18n.js";
import { git, here } from "../lib/git.js";
import { readChanges, fileDiff, commitFileDiff, unifiedRows, splitRows, history, commitFiles, isImage, imageVersions, imageSize, fit } from "../lib/changes.js";
import { icon, alpha } from "../lib/ui.js";
import { changedTree, filesUnder, savedClosed } from "../lib/tree.js";

const ROW = 20;

// 2code's square badges: added green, modified / renamed blue, deleted and conflicted red.
const badgeColor = (status, th) => (status === "A" ? th.ansi2 : status === "M" || status === "R" ? th.ansi4 : th.ansi1);

function badge(status, th) {
  const color = badgeColor(status, th);
  return div().size(16).flex_none().flex().items_center().justify_center().rounded(3).border_1().border_color(alpha(color, "66")).bg(alpha(color, "14"))
    .text_size(10).font_semibold().text_color(color).child(status);
}

export function openDiffDialog(tab = "changes") {
  const { cwd, on } = here();
  openOverlay({ mod: "2code", kind: "dialog", width: 0.92, height: 0.88, props: { part: "diff", tab, cwd, on } });
}

export function reviewList(root) {
  const all = shared("2code.review");
  return (all && typeof all === "object" && Array.isArray(all[root])) ? all[root] : [];
}
export function setReviewList(root, list) {
  const all = { ...(shared("2code.review") ?? {}) };
  if (list.length) all[root] = list; else delete all[root];
  setShared("2code.review", all);
}

export class Diff {
  init(p, cx) {
    const { cwd, on } = p;
    this.on = on;
    this.tab = p.tab === "history" ? "history" : "changes";
    this.view = localStorage.getItem("view") === "split" ? "split" : "unified";
    // Keep the existing list and folded-folder preferences.
    this.list = localStorage.getItem("changesView") === "flat" ? "flat" : "tree";
    this.closed = new Set(savedClosed());
    this.files = []; this.commits = []; this.commit = null; this.commitFiles = [];
    this.file = null; this.rows = []; this.split = []; this.note = null; this.images = null; this.sel = null;
    this.comment = InputState.new({ placeholder: t("commentPlaceholder") });
    this.comment.on("submit", (_e, cx) => this.addComment(cx));
    // Shift-click extends a selection; virtual list clicks carry no modifiers,
    // so the dialog keeps the keyboard and follows Shift itself.
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.shift = false;
    cx.spawn(async (cx) => {
      try {
        const top = cwd && await git(cwd, ["rev-parse", "--show-toplevel"], on);
        if (!top?.ok) { this.error = t("notGit"); return; }
        this.branch = (await git(top.out, ["branch", "--show-current"], on)).out || "HEAD";
        this.root = top.out;
        await this.reload(cx);
      } catch (e) { this.error = String(e?.message ?? e); }
      finally { cx.notify(); }
    });
  }

  close() {
    this.comment?.release();
  }

  async reload(cx) {
    if (!this.root) return;
    const tab = this.tab;
    const token = this.loadToken = (this.loadToken ?? 0) + 1;
    const current = () => this.loadToken === token && this.tab === tab;
    this.error = null;
    try {
      if (tab === "history") {
        const commits = await history(this.root, this.on);
        if (current()) this.commits = commits;
      } else {
        const { files, hasHead, limited } = await readChanges(this.root, this.on);
        if (!current()) return;
        this.files = files; this.hasHead = hasHead; this.limited = limited;
        if (this.file && !files.some((f) => f.path === this.file.path)) this.showFile(null);
        if (!this.file && files.length) await this.openFile(files[0], cx);
      }
    } catch (e) { if (current()) this.error = String(e?.message ?? e); }
    cx.notify();
  }

  showFile(f) {
    this.diffToken = (this.diffToken ?? 0) + 1;
    this.file = f; this.rows = []; this.split = []; this.note = null; this.images = null;
    this.clearSelection();
  }

  async openFile(f, cx) {
    this.showFile(f);
    cx.notify();
    if (!f) return;
    const token = this.diffToken;
    const current = () => this.diffToken === token;
    try {
      if (isImage(f.path) && !this.on) {
        const cacheRel = "mods/2code/.cache/diff", cacheDir = `${appHome()}/${cacheRel}`;
        const imgs = this.commit
          ? await imageVersions(this.root, cacheDir, cacheRel, f, `${this.commit.hash}^`, this.commit.hash)
          : await imageVersions(this.root, cacheDir, cacheRel, f, "HEAD");
        for (const k of ["before", "after"]) if (imgs[k]) imgs[k] = { rel: imgs[k], ...(await imageSize(imgs[k]) ?? { w: 360, h: 220 }) };
        if (!current()) return;
        this.images = imgs;
      }
      const d = this.commit ? await commitFileDiff(this.root, this.on, this.commit.hash, f) : await fileDiff(this.root, this.on, f, this.hasHead);
      if (!current()) return;
      if (d.lines) {
        this.rows = unifiedRows(d.lines).map((r, idx) => ({ ...r, idx }));
        this.split = splitRows(this.rows);
      } else this.note = t(d.note === "binary" ? "binaryChanged" : d.note === "unreadable" ? "fileUnreadable" : "noTextDiff");
    } catch (e) { if (current()) this.note = `${t("diffUnreadable")}: ${e?.message ?? e}`; }
    cx.notify();
  }

  setTab(tab, cx) {
    this.tab = tab; this.commit = null; this.commitFiles = []; this.showFile(null);
    cx.spawn(async (cx) => { await this.reload(cx); });
    cx.notify();
  }

  pickCommit(c, cx) {
    this.commit = c; this.commitFiles = []; this.showFile(null);
    cx.spawn(async (cx) => {
      const files = await commitFiles(this.root, this.on, c.hash).catch(() => []);
      if (this.commit !== c) return;
      this.commitFiles = files;
      if (files.length) await this.openFile(files[0], cx);
      cx.notify();
    });
    cx.notify();
  }

  setView(view) {
    if (view === this.view) return;
    this.view = view; localStorage.setItem("view", view);
    this.clearSelection();
    this.handle.focus();
  }

  clearSelection() {
    this.sel = null;
    this.comment.set_value("");
  }

  // Line selection: click a line, shift-click to extend.
  selectKey(key, cx) {
    const [kind, n] = key.split(":"), i = Number(n);
    if (this.view === "unified" && kind === "u") this.select(this.rows[i], cx);
  }

  select(row, cx) {
    if (!row || row.kind === "@" || row.kind === "") return;
    // Click a line, then another to make it a range (or shift-click); a third
    // click starts over.
    const single = this.sel && this.sel.a === this.sel.b;
    const extend = this.sel && (this.shift || (single && row.idx !== this.sel.a));
    if (extend) {
      this.sel = { a: this.sel.a, b: row.idx };
    } else {
      if (this.sel && (!single || row.idx !== this.sel.a)) this.clearSelection();
      this.sel = { a: row.idx, b: row.idx };
    }
    cx.notify();
    cx.spawn(async () => { if (this.view === "unified" && this.sel) this.comment.focus(); });
  }

  selected() {
    if (this.view !== "unified" || !this.sel) return [];
    const lo = Math.min(this.sel.a, this.sel.b), hi = Math.max(this.sel.a, this.sel.b);
    return this.rows.slice(lo, hi + 1).filter((r) => r.kind !== "@" && r.kind !== "");
  }

  rangeLabel(rows) {
    const nums = rows.map((r) => r.new ?? r.old).filter((n) => n !== undefined);
    if (!nums.length) return "";
    const a = Math.min(...nums), b = Math.max(...nums);
    return a === b ? `${a}` : `${a}-${b}`;
  }

  addComment(cx) {
    const text = this.comment.value().trim(), rows = this.selected();
    if (!text || !rows.length || !this.file) return;
    const list = reviewList(this.root);
    setReviewList(this.root, [...list, { file: this.file.path, range: this.rangeLabel(rows), code: rows.map((r) => `${r.kind === " " ? " " : r.kind}${r.text}`).join("\n"), body: text }]);
    this.clearSelection();
    cx.notify();
  }

  // ---- drawing ----

  lineRow(r, th, selected) {
    if (r.kind === "@" || r.kind === "") return div().w_full().px(10).h(ROW).flex_none().truncate().bg(th.raised).text_color(th.muted).child(r.text);
    return h_flex().w_full().h(ROW).flex_none().gap(8).cursor_pointer()
      .when(r.kind === "+", (e) => e.bg(alpha(th.ansi2, "18"))).when(r.kind === "-", (e) => e.bg(alpha(th.ansi1, "18")))
      .when(selected, (e) => e.bg(th.selection))
      .child(div().w(36).flex_none().text_right().text_color(th.dim).child(r.old === undefined ? "" : String(r.old)))
      .child(div().w(36).flex_none().text_right().text_color(th.dim).child(r.new === undefined ? "" : String(r.new)))
      .child(div().w(10).flex_none().text_color(th.dim).child(r.kind === " " ? "" : r.kind))
      .child(div().flex_1().min_w(0).whitespace_nowrap().child(r.text));
  }

  splitCell(r, side, th) {
    if (!r) return div().flex_1().min_w(0).h_full().bg(alpha(th.raised, "80"));
    const num = side === "left" ? r.old : r.new;
    const mark = side === "left" ? r.kind === "-" : r.kind === "+";
    return h_flex().flex_1().min_w(0).h_full().gap(8).overflow_hidden()
      .when(mark, (e) => e.bg(alpha(side === "left" ? th.ansi1 : th.ansi2, "18")))
      .child(div().w(36).flex_none().text_right().text_color(th.dim).child(num === undefined ? "" : String(num)))
      .child(div().flex_1().min_w(0).whitespace_nowrap().child(r.text));
  }

  diffBody(th, width, compact) {
    if (!this.file) return div().p(16).text_color(th.dim).child(this.tab === "history" && !this.commit ? t("pickCommit") : t("selectFile"));
    const lo = this.sel ? Math.min(this.sel.a, this.sel.b) : -1, hi = this.sel ? Math.max(this.sel.a, this.sel.b) : -2;
    const inSel = (r) => r && r.idx >= lo && r.idx <= hi;
    const font = settings().font_family ?? "JetBrains Mono";
    const zoom = settings().zoom;
    const imageWidth = Math.max(1, Math.min(360, Math.floor(((this.previewSize?.width ?? width * zoom) / zoom - 38) / 2)));
    const imageHeight = Math.max(1, Math.min(220, Math.floor((this.previewSize?.height ?? 160 * zoom) / zoom - 48)));
    const preview = (key) => {
      const img = this.images[key];
      if (!img) return div().h(60).text_color(th.dim).child("—");
      const { w, h } = fit(img, imageWidth, imageHeight);
      return image(img.rel).w(w).h(h).flex_none();
    };
    return v_flex().id("diff-preview").flex_1().min_h(0)
      .on_size_change((size, cx) => { this.previewSize = size; cx.notify(); })
      .when(Boolean(this.images), (el) => el.child(h_flex().p(12).gap(12).items_start().border_b(1).border_color(th.border)
        .children([["before", t("before")], ["after", t("after")]].map(([k, label]) => v_flex().flex_1().min_w(0).gap(6)
          .child(div().text_size(11).text_color(th.dim).child(label))
          .child(preview(k))))))
      .when(Boolean(this.note) && !this.images, (el) => el.child(div().p(16).text_color(th.dim).child(this.note)))
      .when(!this.note, (el) => el.child(div().flex_1().min_h(0).relative().font_family(font).text_size(12)
        .child(this.view === "split"
          ? v_virtual_list("diff-split", this.split.length, ROW, (i) => `s:${i}`, (range) => this.split.slice(range.start, range.end).map((x) =>
            x.hunk ? div().w_full().px(10).h(ROW).flex_none().truncate().bg(th.raised).text_color(th.dim).child(x.hunk.text)
              : h_flex().w_full().h(ROW).flex_none().child(this.splitCell(x.left, "left", th)).child(div().w(1).h_full().bg(th.border)).child(this.splitCell(x.right, "right", th)))).absolute().inset_0()
          // Nested flex leaves size_full() with no height here; pin to the box instead.
          : div().id("diff-x").absolute().inset_0().overflow_x_scrollbar().child(div().w_full().min_w(Math.max(400, ...this.rows.map((r) => r.text.length * 7.3 + 120))).h_full()
            .child(v_virtual_list("diff-unified", this.rows.length, ROW, (i) => `u:${i}`, (range) => this.rows.slice(range.start, range.end).map((r) => this.lineRow(r, th, inSel(r)))).on_item_click((key, cx) => this.selectKey(key, cx)).size_full())))
        .child(Scrollbar.vertical(this.view === "split" ? "diff-split" : "diff-unified").viewport_from_layout().absolute().inset_0())))
      .when(this.view === "split" && this.rows.length > 0, (el) => el.child(div().px(12).py(8).border_t(1).border_color(th.border)
        .text_size(11).text_color(th.muted).child(t("commentInUnified"))))
      .when(this.selected().length > 0, (el) => el.child(h_flex().p(10).gap(8).items_center().border_t(1).border_color(th.border).bg(th.raised)
        .child(icon("message", 14).text_color(th.muted))
        .child(v_flex().min_w(0).max_w(compact ? 100 : 260)
          .child(div().truncate().text_size(12).text_color(th.muted).child(`${this.file.path.split("/").pop()}:${this.rangeLabel(this.selected())}`))
          .when(this.sel && this.sel.a === this.sel.b, (e) => e.child(div().text_size(10.5).text_color(th.dim).child(t("extendHint")))))
        .child(div().flex_1().min_w(0).px(10).rounded(6).border_1().border_color(th.accent).bg(th.background).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.comment).h(30).text_size(12.5).text_color(th.foreground)))
        .child(div().id("add-comment").h(30).px(12).flex().items_center().rounded(6).bg(th.solid).text_color(th.solid_foreground).text_size(12).cursor_pointer()
          .on_click((_e, cx) => this.addComment(cx)).child(t("addComment")))
        .child(div().id("clear-sel").size(24).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(th.dim)
          .on_click((_e, cx) => { this.clearSelection(); cx.notify(); }).child(icon("x", 12)))));
  }

  fileRow(f, th, depth = 0) {
    const parts = f.path.split("/"), name = parts.pop(), active = this.file?.path === f.path;
    // In the tree a file's name lines up under its folder's name.
    const indent = this.list === "tree" ? 28 + depth * 12 : 6;
    return h_flex().id(`f-${f.path}`).h(30).flex_none().mx(4).pl(indent).pr(6).gap(8).items_center().rounded(4).cursor_pointer()
      .bg(active ? th.selected : th.popover).hover((s) => s.bg(th.hover))
      .on_click((_e, cx) => cx.spawn(async (cx) => { await this.openFile(f, cx); }))
      .when(this.list === "tree", (el) => el.child(div().flex_1().min_w(0).truncate().text_color(th.foreground)
        .child(f.from ? `${name}  ← ${f.from}` : name)))
      .when(this.list === "flat", (el) => el.child(div().flex_none().max_w(170).truncate().text_color(th.foreground).child(name)))
      .when(this.list === "flat", (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(th.muted)
        .child(f.from ? `← ${f.from}` : parts.join("/"))))
      .child(div().flex_none().text_size(11).text_color(th.ansi2).child(f.add ? `+${f.add}` : ""))
      .child(div().flex_none().text_size(11).text_color(th.ansi1).child(f.del ? `-${f.del}` : ""))
      .child(badge(f.status, th));
  }

  // Folders and files as one flat list of rows, with fixed-height rows.
  listRows(files) {
    if (this.list === "flat") return files.map((file) => ({ kind: "file", file, depth: 0 }));
    return changedTree(files, this.closed);
  }

  setList(list, cx) {
    this.list = list;
    localStorage.setItem("changesView", list);
    cx.notify();
  }

  toggleFolder(path, cx) {
    if (this.closed.has(path)) this.closed.delete(path);
    else this.closed.add(path);
    localStorage.setItem("changesClosed", JSON.stringify([...this.closed]));
    cx.notify();
  }

  folderRow(row, th, under) {
    const closed = this.closed.has(row.path);
    const add = under.reduce((n, f) => n + f.add, 0), del = under.reduce((n, f) => n + f.del, 0);
    return h_flex().id(`fg-${row.path}`).h(30).flex_none().mx(4).pl(4 + row.depth * 12).pr(6).gap(7).items_center()
      .rounded(4).cursor_pointer().text_color(th.muted).hover((s) => s.bg(th.hover))
      .on_click((_e, cx) => this.toggleFolder(row.path, cx))
      .child(icon(closed ? "chevron-right" : "chevron-down", 11))
      .child(icon("folder", 13))
      .child(div().flex_1().min_w(0).truncate().text_color(th.foreground).child(row.name))
      .child(div().text_size(11).text_color(th.muted).child(String(under.length)))
      .when(add > 0, (el) => el.child(div().text_size(11).text_color(th.ansi2).child(`+${add}`)))
      .when(del > 0, (el) => el.child(div().text_size(11).text_color(th.ansi1).child(`-${del}`)));
  }

  // The rows of a file list, folders nested or flat.
  fileRows(files, th) {
    return this.listRows(files).map((row) => row.kind === "folder"
      ? this.folderRow(row, th, filesUnder(files, row.path))
      : this.fileRow(row.file, th, row.depth));
  }

  changesList(th) {
    return v_flex().size_full()
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().border_b(1).border_color(th.border)
        .child(div().text_size(12).text_color(th.muted).child(t("changedFiles", { count: this.files.length })))
        .child(div().id("dlg-view").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(th.dim)
          .hover((s) => s.bg(th.hover).text_color(th.foreground))
          .tooltip(this.list === "tree" ? t("showAsFlat") : t("showAsTree"))
          .on_click((_e, cx) => this.setList(this.list === "tree" ? "flat" : "tree", cx))
          .child(icon(this.list === "tree" ? "rows" : "folder", 13))))
      .child(v_flex().id("dlg-files").flex_1().min_h(0).py(4).overflow_y_scrollbar().children(this.fileRows(this.files, th))
        .when(!this.files.length, (el) => el.child(div().p(10).text_size(12).text_color(th.dim).child(t("noChanges")))))
      .when(this.limited, (el) => el.child(div().p(10).text_size(11).text_color(th.dim).child(t("changesLimited"))));
  }

  historyList(th) {
    if (this.commit) return v_flex().size_full()
      .child(h_flex().h(36).flex_none().px(8).gap(6).items_center().border_b(1).border_color(th.border)
        .child(div().id("back").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer().text_color(th.dim).hover((s) => s.bg(th.hover))
          .on_click((_e, cx) => { this.commit = null; this.commitFiles = []; this.showFile(null); cx.notify(); }).child(icon("chevron-left", 14)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(th.muted).child(`${this.commit.short} ${this.commit.subject}`)))
      .child(v_flex().id("dlg-commit-files").flex_1().min_h(0).py(4).overflow_y_scrollbar().children(this.fileRows(this.commitFiles, th))
        .when(!this.commitFiles.length, (el) => el.child(div().p(10).text_size(12).text_color(th.dim).child(t("noFileChanges")))));
    return v_flex().id("dlg-commits").size_full().py(4).overflow_y_scrollbar()
      .children(this.commits.map((c) => v_flex().id(`c-${c.hash}`).mx(4).px(8).py(6).gap(2).rounded(4).cursor_pointer().hover((s) => s.bg(th.hover))
        .on_click((_e, cx) => this.pickCommit(c, cx))
        .child(div().truncate().text_color(th.foreground).child(c.subject))
        .child(h_flex().gap(6).text_size(11).text_color(th.dim).child(div().font_family("JetBrains Mono").child(c.short)).child(div().truncate().child(`${c.author} · ${c.when}`)))))
      .when(!this.commits.length, (el) => el.child(div().p(10).text_size(12).text_color(th.dim).child(t("noCommits"))));
  }

  render() {
    const th = theme();
    const zoom = settings().zoom;
    const width = (this.size?.width ?? 960 * zoom) / zoom;
    const height = (this.size?.height ?? 540 * zoom) / zoom;
    const compact = width < 620;
    const listWidth = Math.min(360, Math.round(width * 0.38));
    const listHeight = Math.min(140, Math.max(66, height * 0.27));
    shared("2code.locale"); shared("2code.review");
    const queued = this.root ? reviewList(this.root).length : 0;
    const seg = (id, label, on, click, glyph) => h_flex().id(id).h(26).px(9).gap(5).items_center().rounded(5).cursor_pointer().text_size(12)
      .bg(on ? th.background : th.raised).text_color(on ? th.foreground : th.dim).when(on, (e) => e.shadow_sm())
      .on_click(click).when(Boolean(glyph) && !(compact && queued > 0), (e) => e.child(icon(glyph, 13))).child(label);
    const f = this.file;
    const body = compact ? v_flex() : h_flex();
    return v_flex().id("diff-dialog").size_full().min_h(0).bg(th.popover).text_color(th.foreground).text_size(13)
      .track_focus(this.handle).on_modifiers_changed((e) => { this.shift = Boolean(e.modifiers?.shift); })
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .child(h_flex().min_h(46).flex_none().px(12).py(6).gap(compact ? 5 : 10).flex_wrap().items_center().border_b(1).border_color(th.border)
        .child(h_flex().min_w(0).max_w(compact ? 90 : 180).gap(5).items_center()
          .when(compact && queued > 0, (el) => el.w(14).flex_none().tooltip(this.branch ?? ""))
          .child(icon("git-branch", 14).text_color(th.muted))
          .when(!compact || queued === 0, (el) => el.child(div().min_w(0).truncate().font_semibold().child(this.branch ?? ""))))
        .child(h_flex().flex_none().p(3).gap(2).rounded(7).bg(th.raised)
          .child(seg("tab-changes", t("changes"), this.tab === "changes", (_e, cx) => this.setTab("changes", cx), "git-compare"))
          .child(seg("tab-history", t("history"), this.tab === "history", (_e, cx) => this.setTab("history", cx), "clock")))
        .when(!compact, (el) => el.child(div().flex_1()))
        .when(queued > 0, (el) => el.child(h_flex().id("review").h(28).flex_none().px(10).gap(6).items_center().rounded(6).border_1().border_color(th.input).cursor_pointer().text_size(12)
          .hover((s) => s.bg(th.hover))
          .on_click(() => openOverlay({ mod: "2code", kind: "dialog", width: 620, height: 0.7, props: { part: "review", root: this.root } }))
          .child(icon("message", 13)).child(t("reviewCount", { count: queued }))))
        .child(h_flex().flex_none().p(3).gap(2).rounded(7).bg(th.raised)
          .child(seg("v-unified", t("unified"), this.view === "unified", (_e, cx) => { this.setView("unified"); cx.notify(); }, "rows"))
          .child(seg("v-split", t("split"), this.view === "split", (_e, cx) => { this.setView("split"); cx.notify(); }, "columns")))
        .child(div().id("close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer().text_color(th.dim).hover((s) => s.bg(th.hover))
          .on_click(() => closeOverlay(props().overlay)).child(icon("x", 14))))
      .child(body.flex_1().min_h(0)
        .child(v_flex().flex_none().min_h(0).border_color(th.border)
          .when(compact, (el) => el.w_full().h(listHeight).border_b(1))
          .when(!compact, (el) => el.w(listWidth).h_full().border_r(1))
          .child(this.tab === "changes" ? this.changesList(th) : this.historyList(th)))
        .child(v_flex().flex_1().min_w(0).min_h(0)
          .when(compact, (el) => el.w_full()).when(!compact, (el) => el.h_full())
          .when(Boolean(f), (el) => el.child(h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(1).border_color(th.border)
            .child(badge(f.status, th)).child(div().flex_1().min_w(0).truncate().text_size(12.5).child(f.from ? `${f.from} → ${f.path}` : f.path))
            .child(div().text_size(11).text_color(th.ansi2).child(`+${f.add}`)).child(div().text_size(11).text_color(th.ansi1).child(`-${f.del}`))))
          .child(this.diffBody(th, compact ? width : width - listWidth, compact))))
      .when(Boolean(this.error), (el) => el.child(div().px(14).py(8).border_t(1).border_color(th.border).text_size(12).text_color(th.ansi1).child(this.error)));
  }
}

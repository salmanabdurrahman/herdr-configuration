// The 2code top bar: the side-panel switch (Files / Git with +/- stats), the
// project (click: open its folder) and branch (click: switch branch) in the
// middle, then the pull request, "Open in…" and the project's settings.
import { div, svg } from "gpui-kit";
import { Button, h_flex } from "gpui-base";
import { run, theme, layout, setShared, shared, openOverlay, exec, window, settings, panes } from "herdr";
import { savedProjects, projectName } from "../lib/projects.js";
import { t } from "../lib/i18n.js";
import { repoOf, here } from "../lib/git.js";
import { reveal } from "../lib/os.js";
import { icon, stop, find, alpha, SIDEBAR_RAIL_WIDTH } from "../lib/ui.js";
import { readChanges } from "../lib/changes.js";
import { openDiffDialog } from "./diff.js";

const PR_EVERY = 60_000;
const PANEL_WIDTH = { files: 260, "usage-panel": 420 };
const panelWidthKey = (id) => `2code.panel-width.${id}`;

export class Topbar {
  static COMMANDS = ["toggleUsage"];

  command(name) {
    if (name === "toggleUsage") this.togglePanel("usage-panel");
  }

  init(_props, cx) {
    this.stats = { add: 0, del: 0 };
    this.repo = null;
    this.prs = {}; // "root:branch" -> { pr, at }
    this.prBusy = new Set();
    this.refresh(cx);
    cx.timer.every(3000, (cx) => { if (window()?.visible !== false) this.refresh(cx); });
  }

  // What the bar describes: the focused folder on its machine.
  static key() {
    const { cwd, on, space, branch } = here();
    return JSON.stringify([on, cwd, space?.id, branch]);
  }

  refresh(cx) {
    const { cwd, on, branch } = here();
    const key = Topbar.key();
    if (this.context?.key !== key) this.context = { key };
    const context = this.context;
    if (context.loading || !cwd) return;
    context.loading = true;
    const current = () => this.context === context && Topbar.key() === key;
    cx.spawn(async (cx) => {
      try {
        const repo = await repoOf(cwd, on);
        if (!current()) return;
        let add = 0, del = 0;
        if (repo) {
          const changes = await readChanges(repo.top, on, undefined, current);
          if (!changes || !current()) return;
          for (const file of changes.files) {
            add += file.add;
            del += file.del;
          }
          if (current()) this.pullRequest(repo.top, branch, on, cx);
        }
        if (current()) { this.repo = repo; this.stats = { add, del }; context.ready = true; }
      } catch {}
      finally { context.loading = false; cx.notify(); }
    });
  }

  // The branch's pull request through `gh`, at most once a minute per branch.
  pullRequest(root, branch, on, cx) {
    if (!branch) return;
    const id = `${on ?? ""}:${root}:${branch}`, seen = this.prs[id];
    if (this.prBusy.has(id) || (seen && Date.now() - seen.at < PR_EVERY)) return;
    this.prBusy.add(id);
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", ["pr", "list", "--head", branch, "--state", "all", "--limit", "1", "--json", "number,state,isDraft,url"], { cwd: root, on, timeout: 20_000 }).catch(() => null);
        if (r?.code !== 0) return;
        const list = JSON.parse(r.stdout);
        this.prs[id] = { pr: Array.isArray(list) ? (list[0] ?? null) : null, at: Date.now() };
        cx.notify();
      } catch {}
      finally { this.prBusy.delete(id); }
    });
  }

  togglePanel(id) {
    const panel = find(layout(), "panel");
    if (!panel?.children?.some((child) => child.id === id)) return;
    const width = panel.size?.px;
    if (PANEL_WIDTH[panel.active] && Number.isFinite(width)) setShared(panelWidthKey(panel.active), width);
    if (!panel.hidden && panel.active === id) {
      run("layout.hide", { id: "panel" });
      return;
    }
    if (panel.active !== id) {
      const saved = shared(panelWidthKey(id));
      const target = Number.isFinite(saved) ? saved : PANEL_WIDTH[id];
      run("layout.resize", { id: "panel", px: Math.max(panel.min ?? 0, Math.min(panel.max ?? Infinity, target)) });
      run("layout.select", { stack: "panel", child: id });
    }
    run("layout.show", { id: "panel" });
  }

  panelButton(id, glyph, label, th) {
    const panel = find(layout(), "panel");
    const active = panel && !panel.hidden && panel.active === id;
    return Button.new(`mode-${id}`).tab_stop(true).selected(Boolean(active)).focus((s) => s.bg(th.selected)).flex().accessibility_label(label).tooltip(label).h(26).px(8).gap(5).items_center().rounded(6).cursor_pointer()
      .bg(active ? th.background : th.raised).text_color(active ? th.foreground : th.dim)
      .when(active, (el) => el.shadow_sm())
      .hover((s) => s.text_color(th.foreground)).on_mouse_down("left", stop)
      .on_click(() => this.togglePanel(id))
      .child(glyph);
  }

  prChip(pr, th) {
    const rawState = String(pr.state ?? "open").toLowerCase();
    const state = pr.isDraft && rawState === "open" ? "draft" : rawState;
    const color = state === "open" ? th.ansi2 : state === "merged" ? th.ansi5 : state === "closed" ? th.ansi1 : th.dim;
    return h_flex().id("pr").h(24).px(8).gap(5).items_center().rounded(6).border_1().border_color(alpha(color, "55")).text_size(11.5).text_color(color).cursor_pointer()
      .hover((s) => s.bg(th.hover)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { if (/^https?:\/\//i.test(pr.url ?? "")) cx.open_url(pr.url); })
      .child(icon("git-pull-request", 13)).child(`#${pr.number} ${t(`pr_${state}`)}`);
  }

  openInsights(space) {
    const tabs = new Set(space.tabs.map((tab) => tab.id));
    const all = panes();
    const dashboard = all.find((pane) => pane.mod === "harness-insights" && tabs.has(pane.tab));
    if (!dashboard) return run("tab.new", { name: "Insights", space: space.id, mod: "harness-insights" });
    run("tab.select", { id: dashboard.tab });
    const zoomed = all.find((pane) => pane.tab === dashboard.tab && pane.zoomed);
    if (zoomed && zoomed.pane !== dashboard.pane) run("pane.zoom", { pane: zoomed.pane });
    return run("pane.focus", { pane: dashboard.pane });
  }

  render(cx) {
    const th = theme();
    shared("2code.locale");
    const agyEmail = shared("agy-accounts.v1")?.activeEmail;
    const agyTip = typeof agyEmail === "string" && agyEmail ? `${t("agyAccounts")} — ${agyEmail}` : t("agyAccounts");
    const { space, branch, on } = here();
    const sidebar = find(layout(), "sidebar");
    // Another space or folder than the last refresh: refresh now, and show what
    // Herdr knows until it lands rather than the previous project's numbers.
    const key = Topbar.key();
    const current = this.context?.key === key && this.context.ready;
    if (this.context?.key !== key) this.refresh(cx);
    const repo = current ? this.repo : null;
    const saved = repo ? savedProjects().find((p) => p.path === repo.main && (p.machine ?? null) === (on ?? null)) : null;
    const name = repo ? projectName(saved ?? { path: repo.main }) : space?.name ?? "";
    const stats = current ? this.stats : { add: 0, del: 0 };
    const pr = repo && branch ? this.prs[`${on ?? ""}:${repo.top}:${branch}`]?.pr : null;
    // macOS draws its window buttons at the layout's traffic_lights over this
    // bar when the sidebar is hidden or narrower than they are (as Herdr's own
    // tab bar does). Lights are in window px; the layout's sizes scale with zoom.
    const w = window(), root = layout();
    const sidebarPx = sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0;
    const narrow = !sidebar?.hidden && sidebarPx < SIDEBAR_RAIL_WIDTH;
    const lightsPad = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(12, (root.traffic_lights[0] + 64) / (settings().zoom ?? 1) - sidebarPx)
      : 12;
    const ghost = (id, glyph, tip, click) => Button.new(id).tab_stop(true).focus((s) => s.bg(th.selected)).size(28).flex().items_center().justify_center().rounded(6)
      .bg(th.raised).text_color(th.muted).hover((s) => s.bg(th.hover).text_color(th.foreground)).on_mouse_down("left", stop).accessibility_label(tip).tooltip(tip)
      .on_click(click).child(icon(glyph, 15));
    return h_flex().size_full().px(12).pl(lightsPad).gap(8).items_center().bg(th.chrome).border_b(1).border_color(th.border).text_size(13)
      // Hidden or folded to a rail: the way back is here.
      .when(Boolean(sidebar?.hidden) || narrow, (el) => el.child(div().id("sidebar-show").size(26).flex().items_center().justify_center().rounded(6)
        .text_color(th.dim).hover((s) => s.bg(th.hover)).on_mouse_down("left", stop)
        .on_click(() => (sidebar?.hidden ? run("layout.show", { id: "sidebar" }) : run("layout.resize", { id: "sidebar", px: 250 })))
        .child(icon("sidebar", 15))))
      .child(h_flex().flex_1().min_w(0).justify_center().gap(8).items_center()
        .child(div().id("project-name").font_semibold().text_size(14).text_color(th.foreground).truncate().rounded(5).px(4)
          .when(Boolean(repo && !on), (el) => el.cursor_pointer().hover((s) => s.bg(th.hover)).tooltip(repo.top).on_mouse_down("left", stop).on_click(() => reveal(repo.top)))
          .child(name))
        .when(Boolean(branch), (el) => el.child(h_flex().id("branch").gap(4).px(4).items_center().rounded(5).text_color(th.dim)
          .when(Boolean(repo), (e) => e.cursor_pointer().hover((s) => s.bg(th.hover).text_color(th.foreground)).on_mouse_down("left", stop)
            .on_click(() => openOverlay({ mod: "2code", kind: "dialog", width: 520, height: 0.7, props: { part: "branches", root: repo.top, on } })))
          .child(icon("git-branch", 13)).child(div().truncate().child(branch)))))
      .when(Boolean(pr), (el) => el.child(this.prChip(pr, th)))
      .child(h_flex().p(3).gap(2).rounded(8).bg(th.raised)
        .child(this.panelButton("files", icon("folder", 14), t("files"), th))
        .when(Boolean(find(root, "usage-panel")), (el) => el.child(this.panelButton("usage-panel",
          svg("mods/usage-limits/icons/gauge.svg").size(14).flex_none(), t("usage"), th)))
        .when(Boolean(space), (el) => el.child(Button.new("open-insights").tab_stop(true).focus((s) => s.bg(th.selected)).flex().size(26).items_center().justify_center().rounded(6).cursor_pointer()
          .text_color(th.muted).hover((s) => s.bg(th.hover)).on_mouse_down("left", stop)
          .accessibility_label("Insights").tooltip("Insights").on_click(() => this.openInsights(space))
          .child(icon("chart", 14))))
        .child(Button.new("mode-changes").tab_stop(true).focus((s) => s.bg(th.selected)).flex().h(26).px(8).gap(5).items_center().rounded(6).cursor_pointer()
          .text_color(th.muted).hover((s) => s.bg(th.hover)).on_mouse_down("left", stop)
          .accessibility_label(t("changes")).tooltip(t("changes")).on_click(() => openDiffDialog())
          .child(icon("git-branch", 14))
          .child(div().text_size(11.5).text_color(th.ansi2).child(`+${stats.add}`))
          .child(div().text_size(11.5).text_color(th.ansi1).child(`-${stats.del}`))))
      // The machine's agy login, one account at a time.
      .child(ghost("agy-accounts", "user-round", agyTip, () => run("mod.open", { name: "agy-accounts" })))
      .when(Boolean(repo && !on), (el) => el.child(ghost("open-in", "external-link", t("openIn"),
        () => openOverlay({ mod: "2code", kind: "popup", width: 220, height: 360, props: { part: "openIn", path: repo.top } }))));
  }
}

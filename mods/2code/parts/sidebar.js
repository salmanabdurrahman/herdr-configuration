// The 2code sidebar: projects with their terminal tabs nested.
// - Projects are the saved list (lib/projects.js); any space opened on a repo
//   that isn't in it yet is added, so it stays after its terminals close.
// - Terminal tabs come from the live spaces belonging to each project.
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, run, theme, layout, window, pickFolder, openOverlay, shared, settings } from "herdr";
import { t, resolveLocale } from "../lib/i18n.js";
import { place, repoOf } from "../lib/git.js";
import { savedProjects, addProject, projectKey, projectName } from "../lib/projects.js";
import { githubOwner, githubAvatar } from "../lib/os.js";
import { icon, stop, dot, worst, find, alpha, tabPane, terminalTabName, terminalTabIcon, SIDEBAR_RAIL_WIDTH } from "../lib/ui.js";

// The brand: Herdr's mark and name, and on hover a slot-machine flip to
// 2code's: the shown one rolls out first, the other rolls in a beat later;
// leaving rolls them back. Native transitions, no timers. (`spring` on `top`
// didn't move here; `transition` does.)
export class SidebarHeader {
  init() {
    this.hover = false;
  }

  layer(id, logo, text, shown, away, th, showName) {
    // The policy set with the new target is the one that runs: arriving
    // layers wait a beat and ease out, leaving ones ease in right away.
    const move = shown ? { duration: 380, delay: 70, easing: "ease-out" } : { duration: 260, easing: "ease-in" };
    const fade = shown ? { duration: 260, delay: 70, easing: "ease-out" } : { duration: 180, easing: "ease-in" };
    return h_flex().id(id).absolute().left(0).top(shown ? 0 : away).h(24).gap(8).items_center()
      .opacity(shown ? 1 : 0)
      .transition("top", move)
      .transition("opacity", fade)
      .child(image(logo).size(20).flex_none().rounded(5))
      .when(showName, (el) => el.child(div().text_size(15).font_semibold().text_color(th.foreground).child(text)));
  }

  render() {
    const th = theme(), w = window();
    const width = find(layout(), "sidebar")?.size?.px ?? 250;
    const narrow = width < SIDEBAR_RAIL_WIDTH;
    // macOS draws its window buttons at the layout's traffic_lights spot
    // (vertically centered on this 52px row); on the rail they fill it.
    const lights = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen;
    if (lights && narrow) return div().size_full().bg(th.chrome);
    const showName = width >= (lights ? 226 : 182);
    return h_flex().id("brand-row").size_full().px(narrow ? 0 : 16).items_center().bg(th.chrome)
      .when(lights && !narrow, (el) => el.pl(76))
      .on_hover((h, cx) => { if (this.hover !== h) { this.hover = h; cx.notify(); } })
      .when(narrow, (el) => el.justify_center())
      .when(!narrow, (el) => el.justify_between().child(div().relative().w(110).min_w(0).h(24).overflow_hidden()
        .child(this.layer("brand-herdr", "frame/welcome/herdr.png", "Herdr", !this.hover, -26, th, showName))
        .child(this.layer("brand-2code", "mods/2code/icons/2code.png", "2Code", this.hover, 26, th, showName))))
      .child(div().id("sidebar-toggle").size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(th.dim)
        .hover((s) => s.bg(th.hover).text_color(th.foreground)).on_mouse_down("left", stop)
        .on_click(() => run("layout.toggle", { id: "sidebar" }))
        .child(icon("sidebar", 15)));
  }
}

function savedClosedMap() {
  try {
    const saved = JSON.parse(localStorage.getItem("closed") ?? "{}");
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

export class Sidebar {
  static COMMANDS = ["focusSidebar"];

  command(name) {
    if (name === "focusSidebar") this.handle.focus();
  }

  init(_props, cx) {
    // Arrow keys move through the list while it has the keyboard (a click on
    // the sidebar, or cmd-shift-e / ctrl-shift-j).
    this.handle = cx.focus_handle();
    this.cursor = null;
    this.repo = {};       // space id -> { at, main, top, name }
    this.avatars = {};    // project key -> image path | null
    this.closed = savedClosedMap();
    this.hover = null;
    this.width = 250;
    cx.spawn(async () => { await resolveLocale(); });
    this.refresh(cx);
    cx.timer.every(4000, (cx) => { if (window()?.visible !== false) this.refresh(cx); });
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        // Which repo every open space is in; new repos join the project list.
        const all = panes();
        const openSpaces = spaces();
        const liveIds = new Set(openSpaces.map((s) => s.id));
        for (const id of Object.keys(this.repo)) if (!liveIds.has(id)) delete this.repo[id];
        for (const s of openSpaces) {
          const at = place(s, all);
          if (!at) continue;
          if (this.repo[s.id]?.at !== at) {
            const r = await repoOf(at, s.machine);
            this.repo[s.id] = r ? { at, ...r } : { at, main: at, top: at, name: at.split("/").pop() || at };
            // A shell or Git can report a resolved path instead of the folder
            // originally used to open the project (for example /private/tmp).
            if (!savedProjects().some((p) => (p.machine ?? null) === (s.machine ?? null) && p.path === s.folder)) {
              addProject(this.repo[s.id].main, s.machine ?? null);
            }
          }
        }
        // Each project's GitHub avatar is read once.
        const saved = savedProjects();
        const savedKeys = new Set(saved.map((p) => projectKey(p)));
        for (const k of Object.keys(this.avatars)) if (!savedKeys.has(k)) delete this.avatars[k];
        for (const p of saved) {
          const key = projectKey(p);
          if (!(key in this.avatars)) {
            this.avatars[key] = null;
            const owner = await githubOwner(p.path, p.machine).catch(() => null);
            this.avatars[key] = await githubAvatar(owner);
          }
        }
      } catch {}
      finally { this.busy = false; cx.notify(); }
    });
  }

  // Projects in saved order, with live spaces grouped by repo and machine.
  projects() {
    const saved = savedProjects();
    const open = spaces().map((s) => {
      const on = s.machine ?? null;
      const original = saved.find((p) => (p.machine ?? null) === on && p.path === s.folder);
      return { space: s, key: original ? projectKey(original) : projectKey({ path: this.repo[s.id]?.main, machine: on }) };
    });
    return saved.map((p) => {
      const key = projectKey(p), on = p.machine ?? null;
      const projectSpaces = open.filter((entry) => entry.key === key).map((entry) => entry.space);
      return { path: p.path, on, key, name: projectName(p), spaces: projectSpaces, avatar: this.avatars[key] ?? null };
    });
  }

  toggle(key) {
    this.closed[key] = !this.closed[key];
    localStorage.setItem("closed", JSON.stringify(this.closed));
  }

  addProject() {
    pickFolder({ prompt: t("addProject") }).then(async (folder) => {
      if (!folder) return;
      const r = await repoOf(folder, null).catch(() => null);
      addProject(r?.main ?? folder, null);
      run("space.new", { folder: r?.top ?? folder });
    });
  }

  projectSpace(p) {
    return p.spaces.find((s) => s.active) ?? p.spaces[0];
  }

  openProject(p, newTerminal = false) {
    const space = this.projectSpace(p);
    if (space) {
      if (newTerminal) run("tab.new", { space: space.id, folder: this.repo[space.id]?.top ?? p.path });
      else run("space.select", { id: space.id });
    } else run("space.new", { folder: p.path, machine: p.on ?? "" });
  }

  menu(p) {
    const target = { path: p.path, machine: p.on, name: p.name };
    openOverlay({ mod: "2code", kind: "popup", width: 230, height: 104, props: { part: "menu", kind: "project", target } });
  }

  avatar(p, th, size = 20) {
    if (p.avatar) return image(p.avatar).size(size).flex_none().rounded(5);
    return div().size(size).flex_none().flex().items_center().justify_center().rounded(5).bg(th.raised)
      .text_size(size * 0.55).font_semibold().text_color(th.muted).child((p.name[0] ?? "?").toUpperCase());
  }

  projectRow(p, th, activeTab) {
    const active = p.spaces.some((s) => s.active);
    const open = !this.closed[p.key];
    const status = worst(p.spaces.map((s) => s.status));
    const hovered = this.hover === p.key;
    return h_flex().id(`project-${p.key}`).h(32).px(8).gap(8).items_center().rounded(6).cursor_pointer()
      .bg(active && (!open || !activeTab) ? th.selected : th.chrome).hover((s) => s.bg(th.hover))
      .border_1().border_color(this.ring(p.key) ? th.accent : alpha(th.chrome, "00"))
      .on_hover((h, cx) => { this.hover = h ? p.key : (this.hover === p.key ? null : this.hover); cx.notify(); })
      .on_click(() => { this.cursor = p.key; this.openProject(p); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(p); })
      .child(this.avatar(p, th))
      .child(div().flex_1().min_w(0).truncate().text_color(th.foreground).child(p.name))
      // A folded project summarizes the status of its spaces.
      .when(!open && !hovered && Boolean(dot(status, th)), (el) => el.child(dot(status, th)))
      .when(hovered, (el) => el.child(div().id(`project-terminal-${p.key}`).size(20).flex().items_center().justify_center().rounded(5)
        .text_color(th.dim).hover((s) => s.bg(th.raised).text_color(th.foreground))
        .tooltip(t("newTerminal"))
        .on_click((_e, cx) => { cx.stop_propagation(); this.openProject(p, true); })
        .child(icon("plus", 13))))
      .child(div().id(`project-caret-${p.key}`).size(18).flex().items_center().justify_center().text_color(th.dim)
        .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(p.key); cx.notify(); })
        .child(icon(open ? "chevron-down" : "chevron-right", 13)));
  }

  terminalRows(p, all) {
    return p.spaces.flatMap((space) => space.tabs.flatMap((tab) => {
      const pane = tabPane(tab, all);
      return pane ? [{ id: `terminal-${tab.id}`, p, space, tab, pane }] : [];
    }));
  }

  terminalRow(row, th) {
    const { id, space, tab, pane } = row;
    const label = terminalTabName(tab, pane);
    const active = space.active && tab.active;
    const color = active ? th.foreground : th.muted;
    return h_flex().id(id).h(28).pl(36).pr(8).gap(7).items_center().rounded(6).cursor_pointer()
      .bg(active ? th.selected : th.chrome).hover((st) => st.bg(th.hover))
      .border_1().border_color(this.ring(id) ? th.accent : alpha(th.chrome, "00"))
      .tooltip([label, pane.branch ?? space.branch ?? this.repo[space.id]?.top ?? row.p.path].join(" · "))
      .on_click(() => { this.cursor = id; run("tab.select", { id: tab.id }); })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "2code", kind: "popup", width: 200, props: { part: "menu", kind: "tab", target: { id: tab.id, space: space.id } } });
      })
      .child(terminalTabIcon(pane, color, 13))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(color).child(label))
      .child(div().w(18).flex_none().flex().items_center().justify_center()
        .when(Boolean(dot(tab.status, th)), (el) => el.child(dot(tab.status, th))));
  }

  ring(id) {
    return this.cursor === id && this.handle.is_focused();
  }

  // The rows the arrow keys walk, in screen order.
  navRows(projects, all) {
    return projects.flatMap((p) => [
      { id: p.key, p },
      ...(this.closed[p.key] ? [] : this.terminalRows(p, all)),
    ]);
  }

  key(e, rows, cx) {
    if (!rows.length) return;
    let i = rows.findIndex((r) => r.id === this.cursor);
    const row = rows[i];
    const k = e.key;
    if (k === "down") i = i < 0 ? 0 : Math.min(i + 1, rows.length - 1);
    else if (k === "up") i = i < 0 ? 0 : Math.max(i - 1, 0);
    else if (k === "right" && row && !row.tab) {
      if (this.closed[row.p.key]) this.toggle(row.p.key);
      else if (rows[i + 1]?.tab) i += 1;
    } else if (k === "left" && row) {
      if (row.tab) i = rows.findIndex((r) => r.id === row.p.key);
      else if (!this.closed[row.p.key]) this.toggle(row.p.key);
    } else if ((k === "enter" || k === "space") && row) {
      if (row.tab) run("tab.select", { id: row.tab.id }); else this.openProject(row.p);
    } else if (k === "f10" && e.modifiers?.shift && row) {
      if (row.tab) {
        openOverlay({ mod: "2code", kind: "popup", width: 200, props: { part: "menu", kind: "tab", target: { id: row.tab.id, space: row.space.id } } });
      } else this.menu(row.p);
    } else if (k === "escape") {
      const pane = focused()?.pane;
      if (pane) run("pane.focus", { pane });
    } else return;
    this.cursor = rows[Math.max(0, i)]?.id ?? null;
    cx.stop_propagation();
    cx.notify();
  }

  rail(projects, th) {
    return v_flex().id("project-rail").flex_1().min_h(0).py(2).gap(6).items_center().overflow_y_scrollbar()
      .children(projects.map((p) => {
        const active = p.spaces.some((s) => s.active), status = worst(p.spaces.map((s) => s.status));
        return div().id(`rail-${p.key}`).relative().p(4).rounded(7).cursor_pointer().bg(active ? th.selected : th.chrome).hover((s) => s.bg(th.hover))
          .on_click(() => this.openProject(p))
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(p); })
          .child(this.avatar(p, th, 24))
          .when(Boolean(dot(status, th)), (el) => el.child(div().absolute().top(1).right(1).child(dot(status, th))));
      }));
  }

  render() {
    const th = theme();
    shared("2code.locale"); shared("2code.projects");
    const projects = this.projects();
    const narrow = this.width < SIDEBAR_RAIL_WIDTH;
    const rows = narrow ? projects.map((p) => ({ id: p.key, p })) : this.navRows(projects, panes());
    const activeTab = rows.find((row) => row.space?.active && row.tab.active);
    if (this.handle.is_focused() && !rows.some((row) => row.id === this.cursor)) {
      const p = projects.find((q) => q.spaces.some((s) => s.active));
      this.cursor = activeTab?.id ?? p?.key ?? rows[0]?.id ?? null;
    }
    return v_flex().id("sidebar-root").size_full().min_h(0).bg(th.chrome).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, rows, cx))
      .on_mouse_down("left", (_e, cx) => { this.handle.focus(); cx.notify(); })
      .on_size_change((size, cx) => {
        const logical = size.width / (settings().zoom ?? 1);
        if (Math.abs(logical - this.width) >= 1) { this.width = logical; cx.notify(); }
      })
      .child(h_flex().h(30).px(narrow ? 0 : 16).items_center().when(narrow, (el) => el.justify_center())
        .when(!narrow, (el) => el.justify_between().child(div().text_size(12).text_color(th.dim).child(t("projects"))))
        .child(div().id("project-new").accessibility_label(t("addProject")).tooltip(t("addProject")).size(22).flex().items_center().justify_center().rounded(5).text_color(th.dim)
          .hover((s) => s.bg(th.hover).text_color(th.foreground)).on_click(() => this.addProject())
          .child(icon("plus", 14))))
      .child(narrow ? this.rail(projects, th) : v_flex().id("project-list").flex_1().min_h(0).px(8).gap(1).overflow_y_scrollbar()
        .children(rows.map((row, index) => row.tab ? this.terminalRow(row, th)
          : this.projectRow(row.p, th, activeTab?.p === row.p).when(index > 0, (el) => el.mt(6))))
        .when(!projects.length, (el) => el.child(div().p(8).text_color(th.dim).child(t("noProjects")))))
      .child(h_flex().id("settings").h(32).mx(8).mb(10).px(narrow ? 0 : 8).gap(8).items_center().rounded(6).cursor_pointer()
        .when(narrow, (el) => el.justify_center())
        .text_color(th.muted).hover((s) => s.bg(th.hover).text_color(th.foreground))
        .on_click(() => run("app.settings"))
        .child(icon("settings", 15)).when(!narrow, (el) => el.child(t("settings"))));
  }
}

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

import { compact, exact } from "./format.js";

const labels = { pi: "Pi", agy: "AGY" };
const rule = (t) => div().h(1).bg(t.border).flex_none();
const caption = (text, t) => div().text_size(12).text_color(t.muted).child(text);

function timeline(data, period) {
  const days = [], n = period === "all" ? 90 : Number(period);
  const now = new Date(data.at);
  now.setHours(12, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date(now);
    date.setDate(now.getDate() - i);
    days.push({ key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`, label: `${date.getMonth() + 1}/${date.getDate()}` });
  }
  return days;
}

function history(data, ids, period, width, t) {
  const days = timeline(data, period), colors = { pi: t.accent, agy: t.ansi3 };
  const gap = 2, height = 108;
  const peak = Math.max(0, ...days.map(({ key }) => ids.reduce((n, id) => n + (data.sources[id].periods[period]?.days[key] ?? 0), 0)));
  return v_flex().gap(8)
    .child(div().font_semibold().child("Daily token history"))
    .when(period === "all", (el) => el.child(caption("Last 90 days · totals cover all scanned dates", t)))
    .when(!peak, (el) => el.child(caption("No dated usage in this period", t)))
    .when(peak > 0, (el) => el.child(caption(`Peak day · ${compact(peak)} tokens`, t).tooltip(`${exact(peak)} tokens`))
      .child(div().id("insights-chart").overflow_x_scrollbar().child(h_flex().h(height).gap(gap).items_end().children(days.map(({ key, label }) => {
        const bar = v_flex().w(Math.max(5, Math.floor((width - 30) / days.length - gap))).h(height)
          .flex_none().justify_end().tooltip(`${key}\n${ids.map((id) => `${labels[id]} · ${exact(data.sources[id].periods[period]?.days[key] ?? 0)} tokens`).join("\n")}`);
        return bar.children(ids.map((id) => {
          const tokens = data.sources[id].periods[period]?.days[key] ?? 0;
          return div().w_full().h(tokens ? Math.max(1, Math.round(tokens / peak * height)) : 0).bg(colors[id]);
        }));
      })))).child(h_flex().justify_between().child(caption(days[0].label, t)).child(caption(days.at(-1).label, t))))
    .child(h_flex().gap(12).children(ids.map((id) => h_flex().items_center().gap(5)
      .child(div().size(7).rounded(4).bg(colors[id])).child(caption(labels[id], t)))));
}

function modelTooltip({ name, route, reported, moreReported }) {
  const title = route ? `${route}/${name}` : name;
  if (!reported?.length) return title;
  const detail = moreReported ? `${reported.join(", ")} and others` : reported.join(", ");
  return `${title}\nReported by 9router: ${detail}`;
}

function sourceNote(id, source, t) {
  const notes = [];
  if (source.status === "missing") notes.push("no local history folder");
  else if (source.status === "unavailable") notes.push("usage unavailable");
  else if (source.status === "partial") notes.push("partial coverage");
  if (source.skipped) notes.push(`${source.skipped} skipped or incomplete ${source.skipped === 1 ? "file" : "files"}`);
  if (source.undated) notes.push(`${source.undated} undated ${source.undated === 1 ? "reading" : "readings"} counted only in All time`);
  return notes.length ? caption(`${labels[id]} · ${notes.join(" · ")}`, t) : null;
}

export function dashboard(data, harness, period, width, t) {
  const ids = harness === "all" ? ["pi", "agy"] : [harness];
  const values = ids.map((id) => data.sources[id].periods[period]).filter(Boolean);
  const tokens = values.reduce((n, p) => n + p.tokens, 0), sessions = values.reduce((n, p) => n + p.sessions, 0);
  const hasData = ids.some((id) => ["ok", "partial"].includes(data.sources[id].status));
  const models = ids.flatMap((id) => (data.sources[id].periods[period]?.models ?? []).map(([name, tokens, route, reported, moreReported]) => ({ id, name, tokens, route, reported, moreReported })))
    .sort((a, b) => b.tokens - a.tokens).slice(0, 10);
  const section = () => v_flex().min_w(0).gap(8).p(10).border_1().border_color(t.border).rounded(6);
  return v_flex().min_w(0).gap(12)
    .child(h_flex().gap(12).flex_wrap().items_center()
      .child(section().child(div().text_size(19).font_semibold().when(hasData, (el) => el.tooltip(`${exact(tokens)} tokens`)).child(hasData ? compact(tokens) : "—")).child(caption("Recorded tokens", t)))
      .child(section().child(div().text_size(19).font_semibold().child(hasData ? exact(sessions) : "—")).child(caption("Sessions with usage", t))))
    .children(ids.map((id) => sourceNote(id, data.sources[id], t)).filter(Boolean))
    .child(caption(`Read at ${new Date(data.at).toLocaleTimeString()}`, t))
    .child(section().child(history(data, ids, period, width, t)))
    .child(section().child(div().font_semibold().child("Top models"))
      .when(!models.length, (el) => el.child(caption("No recorded model usage in this period", t)))
      .children(models.map((model) => {
        const { id, name, tokens, route } = model;
        return v_flex().gap(5).child(rule(t))
          .child(h_flex().min_w(0).gap(8).items_center()
            .child(v_flex().flex_1().min_w(0).child(div().truncate().tooltip(modelTooltip(model)).child(name)).child(caption(route ? `${labels[id]} · ${route}` : labels[id], t)))
            .child(div().flex_none().tooltip(`${exact(tokens)} tokens`).child(`${compact(tokens)} tokens`)));
      })));
}

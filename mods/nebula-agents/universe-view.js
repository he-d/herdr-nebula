// Draws the agents' universe (universe.js has the geometry and the timing). What repeats is
// native (`spin`, `loop`): disks turn, stars breathe, planets go round, a question swells. What
// happens once (a star born or gone, a planet out or back, a supernova, a question's ring going
// out, the slow turn) is a target the view sets and `transition` glides to. So the view renders
// to move the stars on (every STEP), at the steps of a supernova, and for each ring of a question.
//
// The pictures are one-colour SVGs (scripts/generate-universe-sprites.mjs) tinted with the star's
// colour, its program's as in the list (planet-kind.js).
import { div, svg } from "gpui-kit";
import { stateColor } from "./planet-kind.js";
import {
  STAR, STEP, ORBIT, MAX_PLANETS, NOVA, NOVA_MS, IGNITE, FADE, LABEL,
  RIPPLE, extentOf, orbitRadius, novaAt, ripplesAt, layoutUniverse, fitScale, angleAt, turn, happenings, mix, unit,
} from "./universe.js";

const DIR = "mods/nebula-agents/universe";
const WHITE = "#ffffff";
// Space is dark whatever the theme, so its text and its faint stars have colours of their own.
const SPACE = "#07070db3";
const INK = { strong: "#dcd7ba", soft: "#a6a69c", faint: "#727169" };
// A star's box at scale 1: its last planet's orbit fits.
const BOX = 2 * (orbitRadius(MAX_PLANETS - 1) + ORBIT.dot + 4);
const ease = (duration, easing = "ease-in-out") => ({ duration, easing });

// An element centred at (c, c) in its star's box, `size` across.
const centred = (el, c, size) => el.absolute().left(c - size / 2).top(c - size / 2).size(size);
// The same, gliding to a new size over `policy` (its left and top too, so it stays centred).
const glide = (el, c, size, policy) => centred(el, c, size)
  .transition("width", policy).transition("height", policy).transition("left", policy).transition("top", policy);

export class Universe {
  constructor() {
    this.statuses = null; // address → status at the last look
    this.kids = new Map(); // address → its planets' addresses at the last look
    this.novas = new Map(); // address → when its supernova began
    this.born = new Map(); // address → when it appeared (a planet's address too)
    this.ghosts = new Map(); // address → { star, until }: stars that went, fading
    this.kidGhosts = new Map(); // planet address → { parent, i, status, until }: planets going back in
    this.drawn = new Map(); // address → { star, at, scale } as last drawn
    this.first = new Set(); // born and not drawn yet: drawn small first, then glide out
    this.rippled = new Set(); // a question's rings drawn so far (each drawn small once, then goes out)
    this.again = false; // something was drawn at its start and needs its second frame
  }

  // Notes what happened since the last look.
  look(stars, now) {
    const statuses = new Map(stars.map((s) => [s.address, s.status]));
    const known = this.statuses !== null;
    const { born, gone, novas } = happenings(this.statuses, statuses);
    for (const a of born) { this.born.set(a, now); this.first.add(a); }
    for (const a of novas) this.novas.set(a, now);
    for (const a of gone) {
      const last = this.drawn.get(a);
      if (last) this.ghosts.set(a, { ...last, until: now + FADE });
    }
    for (const s of stars) {
      const before = this.kids.get(s.address);
      const ids = s.kids.slice(0, MAX_PLANETS).map((k) => k.address);
      if (known && before) {
        for (const k of ids) if (!before.includes(k)) { this.born.set(k, now); this.first.add(k); }
        before.forEach((k, i) => {
          if (!ids.includes(k)) this.kidGhosts.set(k, { parent: s.address, i, until: now + FADE });
        });
      }
      this.kids.set(s.address, ids);
    }
    for (const a of gone) this.kids.delete(a);
    this.statuses = statuses;
    // What is over goes.
    for (const [a, at] of this.novas) if (now - at >= NOVA_MS) this.novas.delete(a);
    for (const [a, at] of this.born) if (now - at >= IGNITE) this.born.delete(a);
    for (const [a, g] of this.ghosts) if (now >= g.until) { this.ghosts.delete(a); this.drawn.delete(a); }
    for (const [k, g] of this.kidGhosts) if (now >= g.until || !this.drawn.has(g.parent)) this.kidGhosts.delete(k);
    for (const id of this.rippled) if (Number(id.split("-ripple-")[1]) < now - RIPPLE.ms - 1000) this.rippled.delete(id);
  }

  // After a render: the ms until the view should render again for something under way (a second
  // frame, a supernova's next phase, a ghost gone, a question's next ring), or null.
  wake(now) {
    const waits = [];
    if (this.again) waits.push(30);
    this.again = false;
    for (const at of this.novas.values()) { const n = novaAt(now - at); if (n) waits.push(n.next + 10); }
    for (const g of [...this.ghosts.values(), ...this.kidGhosts.values()]) waits.push(g.until - now + 10);
    if ([...(this.statuses?.values() ?? [])].includes("blocked")) waits.push(RIPPLE.every - (now % RIPPLE.every) + 10);
    return waits.length ? Math.max(16, Math.min(...waits)) : null;
  }

  // The universe in a w x h area. `stars`: [{ address, status, host, hostName, color, label,
  // showLabel, tip, kids: [{ address, status }], focused, cursor }] in a steady order. `on`: what a
  // star does when clicked, right-clicked or hovered.
  render(t, { stars, w, h, now, on }) {
    const placed = layoutUniverse(stars.map((s) => ({ id: s.address, host: s.host, extent: extentOf(s.kids.length) })));
    const scale = fitScale(placed.radius, w, h);
    // Where the stars will be at the next step: they glide there meanwhile.
    const angle = angleAt(now + STEP);
    const at = (p) => { const q = turn(p, angle); return { x: q.x * scale, y: q.y * scale }; };
    const drawn = [];
    for (const s of stars) {
      const where = at(placed.at.get(s.address) ?? { x: 0, y: 0 });
      this.drawn.set(s.address, { star: s, at: where, scale });
      drawn.push(this.star(t, s, where, scale, now, on));
    }
    if (this.first.size) this.again = true;
    for (const [a, g] of this.ghosts) {
      if (!stars.some((s) => s.address === a)) drawn.push(this.star(t, g.star, g.at, g.scale, now, null, true));
    }
    this.first.clear();
    // More than one machine: a faint ring round each one's stars, its name on top of the ring.
    const machines = placed.hosts.length > 1
      ? placed.hosts.map((hst) => {
        const p = at(hst), r = hst.r * scale;
        const name = stars.find((s) => s.host === hst.host)?.hostName ?? "";
        const glideTo = (el) => el.transition("left", ease(STEP, "linear")).transition("top", ease(STEP, "linear"));
        return div().id(`u-host-${hst.host ?? "here"}`).absolute().left(p.x - r).top(p.y - r).size(2 * r)
          .transition("left", ease(STEP, "linear")).transition("top", ease(STEP, "linear"))
          .child(div().absolute().left(0).top(0).size(2 * r).rounded_full().border(1).border_color("#ffffff12"))
          .child(glideTo(div().absolute().left(r - 50).w(100).top(-7).flex().justify_center())
            .child(div().px(5).rounded(4).bg("#07070d").text_size(9.5).text_color(INK.faint).truncate().child(name)));
      })
      : [];
    const field = Math.max(w, h) + 40;
    return div()
      .child(svg(`${DIR}/field.svg`).absolute().left(-field / 2).top(-field / 2).size(field).text_color(INK.strong).opacity(0.4))
      .children(machines)
      .children(drawn);
  }

  // One star with its planets, at `p` (from the centre). `ghost`: it went, so it fades.
  star(t, s, p, scale, now, on, ghost = false) {
    const box = BOX * scale, c = box / 2;
    const color = s.color, light = mix(color, WHITE, 0.62);
    const novaStart = this.novas.get(s.address);
    const nova = novaStart === undefined ? null : novaAt(now - novaStart);
    const fresh = this.first.has(s.address);
    const born = this.born.has(s.address);
    const status = nova ? "idle" : s.status;
    const dark = nova && ["eclipse", "burst", "fade"].includes(nova.phase);
    // The star's look: how bright it is follows a birth, a supernova or a going.
    const body = div().id(`u-${s.address}-body`).absolute().left(0).top(0).size(box)
      .opacity(ghost ? 0 : fresh ? 0 : dark ? 0.06 : 1)
      .transition("opacity", ghost ? ease(FADE, "ease-in") : born ? ease(IGNITE, "ease-out")
        : nova?.phase === "rebirth" ? ease(NOVA.rebirth) : ease(NOVA.eclipse, "ease-in"))
      .children(this.appearance(t, s, status, c, scale, color, light));
    let el = div().id(`u-${s.address}`).absolute().left(p.x - c).top(p.y - c).size(box)
      .transition("left", ease(STEP, "linear")).transition("top", ease(STEP, "linear"))
      .child(body)
      .children(this.planets(t, s, c, scale, color, nova, ghost));
    if (born && !ghost) {
      // A new star flashes as it lights up.
      const g = STAR.glow * scale;
      el = el.child(glide(svg(`${DIR}/glow.svg`).id(`u-${s.address}-flash`), c, fresh ? g * 0.4 : g * 2.4, ease(IGNITE, "ease-out"))
        .text_color(light).opacity(fresh ? 0.95 : 0).transition("opacity", ease(IGNITE, "ease-out")));
    }
    if (nova && nova.phase !== "rebirth") el = el.children(this.burst(s, c, scale, color, light, nova.phase));
    if (!ghost && status === "blocked") el = el.children(this.ripples(t, s, c, scale, now));
    if (!ghost && !nova && s.status === "done") {
      el = el.child(centred(div(), c, STAR.core * 2.1 * scale).rounded_full().border(2.5).border_color(stateColor(t, "done")));
    }
    if (!ghost && s.cursor) el = el.child(centred(div(), c, STAR.glow * 1.15 * scale).rounded_full().border(1).border_color(t.accent));
    if (!ghost && s.showLabel) {
      // Below the star, its disk and its last planet's orbit.
      const shown = Math.min(s.kids.length, MAX_PLANETS);
      const below = Math.max(STAR.glow / 2, status === "working" ? STAR.disk / 2 : 0, shown ? orbitRadius(shown - 1) + ORBIT.dot : 0);
      el = el.child(div().absolute().left(c - LABEL / 2).w(LABEL).top(c + below * scale).text_center().text_size(10)
        .truncate().text_color(s.focused ? INK.strong : INK.soft).child(s.label));
    }
    if (on && !ghost) {
      const size = Math.max(20, STAR.glow * 0.9 * scale);
      el = el.child(centred(div().id(`u-${s.address}-hit`), c, size).rounded_full().cursor_pointer().tooltip(s.tip)
        .on_hover((over, cx) => on.hover(s, over, cx))
        .on_click((e) => on.click(s, e))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); on.menu(s); }));
    }
    return el;
  }

  // The star by what it does.
  appearance(t, s, status, c, scale, color, light) {
    const layer = (name, size, tint) => centred(svg(`${DIR}/${name}.svg`), c, size * scale).text_color(tint);
    if (status === "working") {
      // A black hole: dust coming in, the disk turning round the shadow, the photon ring.
      return [
        layer("glow", STAR.disk * 1.15, color).opacity(0.45),
        layer("dust", STAR.disk * 1.25, mix(color, WHITE, 0.2)).opacity(0.7).spin(9000),
        layer("disk", STAR.disk, color).spin(2600),
        layer("disk-inner", STAR.disk * 0.72, mix(color, WHITE, 0.45)).spin(1500),
        centred(div(), c, STAR.hole * scale).rounded_full().bg("#000000"),
        layer("photon", STAR.hole * 1.2, light),
      ];
    }
    if (status === "blocked") {
      // A question, as in Agent Universe: the star swells, big and bright in its own colour, and
      // slowly breathes; rings go out from it one after another (ripples()). It doesn't blink.
      const g = STAR.glow * 1.6 * scale, big = g * 1.12;
      const swell = (el, from, to, period) => el.absolute().size(from)
        .loop("width", { from, to, period }).loop("height", { from, to, period })
        .loop("left", { from: c - from / 2, to: c - to / 2, period }).loop("top", { from: c - from / 2, to: c - to / 2, period });
      return [
        swell(svg(`${DIR}/glow.svg`), g, big, 2400).text_color(color),
        layer("corona", STAR.core * 2.3, mix(color, WHITE, 0.3)),
        layer("core", STAR.core * 1.5, mix(color, WHITE, 0.35)),
      ];
    }
    // Idle (and done, which has its ring on top): a calm star that breathes.
    const breath = 4500 + Math.round(unit(s.address, 3) * 1500);
    return [
      layer("glow", STAR.glow, color).loop("opacity", { from: 0.45, to: 0.85, period: breath }),
      layer("corona", STAR.core * 1.7, mix(color, WHITE, 0.4)).opacity(0.75),
      layer("core", STAR.core, light),
    ];
  }

  // A question's rings, in the question's violet: each is drawn small at the star once, then goes
  // out and fades over what is left of its RIPPLE.ms. A ring's id names when it started, so a new
  // one is a new element (a reused one would glide back in).
  ripples(t, s, c, scale, now) {
    const ask = stateColor(t, "blocked");
    const from = STAR.core * 1.5 * scale, to = STAR.glow * 3.2 * scale;
    return ripplesAt(now).map((start) => {
      const id = `u-${s.address}-ripple-${start}`;
      const fresh = !this.rippled.has(id);
      if (fresh) { this.rippled.add(id); this.again = true; }
      const left = Math.max(16, RIPPLE.ms - (now - start));
      return glide(div().id(id), c, fresh ? from : to, ease(left, "ease-out")).rounded_full().border(1.5).border_color(ask)
        .opacity(fresh ? 0.9 : 0).transition("opacity", ease(left, "ease-in"));
    });
  }

  // Its sub-agents as planets. A new one comes out of the star, one that ended goes back in; in a
  // supernova they all fall in, and come out again as it forms anew.
  planets(t, s, c, scale, color, nova, ghost) {
    const ask = stateColor(t, "blocked");
    const tint = (status) => (status === "blocked" ? ask : status === "working" ? mix(color, WHITE, 0.3) : mix(color, "#8a8a99", 0.55));
    const out = [];
    const one = (address, i, status, size, policy) => glide(svg(`${DIR}/orbit-${i}.svg`).id(`u-${address}-orbit`), c, size, policy)
      .text_color(tint(status)).spin(3000 + i * 900 + Math.round(unit(address, 4) * 800));
    const fallen = nova && nova.phase !== "rebirth";
    s.kids.slice(0, MAX_PLANETS).forEach((k, i) => {
      const full = 2 * (orbitRadius(i) + ORBIT.dot + 0.6) * scale;
      const hidden = ghost || fallen || this.first.has(k.address);
      const policy = fallen ? ease(NOVA.implode, "ease-in") : ghost ? ease(FADE, "ease-in") : ease(1200, "ease-out");
      out.push(one(k.address, i, k.status, hidden ? 0 : full, policy));
    });
    for (const [k, g] of this.kidGhosts) if (g.parent === s.address) out.push(one(k, g.i, "idle", 0, ease(FADE, "ease-in")));
    return out;
  }

  // A supernova's light: the ray up and down, and a ring going out. Both wait, too small to see,
  // until the burst, then grow and fade.
  burst(s, c, scale, color, light, phase) {
    const burst = phase === "burst" || phase === "fade";
    const h = (burst ? STAR.glow * 3.4 : 0) * scale, w = h / 10;
    const ring = (burst ? STAR.glow * 2.6 : 0) * scale;
    return [
      div().id(`u-${s.address}-ray`).absolute().left(c - w / 2).top(c - h / 2).w(w).h(h)
        .transition("width", ease(NOVA.burst, "ease-out")).transition("height", ease(NOVA.burst, "ease-out"))
        .transition("left", ease(NOVA.burst, "ease-out")).transition("top", ease(NOVA.burst, "ease-out"))
        .opacity(phase === "fade" ? 0 : 1).transition("opacity", ease(NOVA.fade, "ease-in"))
        .child(svg(`${DIR}/beam.svg`).size_full().text_color(light)),
      glide(div().id(`u-${s.address}-shock`), c, ring, ease(NOVA.burst + NOVA.fade, "ease-out")).rounded_full().border(1.5)
        .border_color(color).opacity(burst ? 0 : 0.9).transition("opacity", ease(NOVA.burst + NOVA.fade, "ease-out")),
    ];
  }
}

// The universe's area: the space behind the stars, the stars round its middle, and a note at the
// top while agents need you (a click goes to the first).
export function universeArea(t, content, asking, onAsk) {
  const ask = stateColor(t, "blocked");
  return div().id("universe").relative().flex_1().min_h(0).mx(8).mb(8).rounded(6).overflow_hidden().bg(SPACE)
    .child(content.absolute().left("50%").top("50%").size(0))
    .when(asking > 0, (el) => el.child(div().absolute().top(6).left(0).w_full().flex().justify_center()
      .child(div().id("u-asking").px(8).h(18).rounded(9).flex().items_center().bg(ask + "30").text_size(10.5).font_semibold()
        .text_color(ask).cursor_pointer().on_click(onAsk).child(asking === 1 ? "Needs you" : `${asking} need you`))));
}

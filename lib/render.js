/*
 * CV renderer, shared by the editor and build.py.
 *
 *   CVRender.render(data, rootElement, { edit: false, assetBase: "" })  -> Promise<{ pages }>
 *
 * Builds A4 pages inside rootElement. Sections flow down their column and continue on a
 * new page when they run out of room; items are never split across pages.
 * In edit mode, editable text carries data-path="<json path>" and list items carry
 * data-item="<json path>", which the editor hooks into.
 */
(function (global) {
  "use strict";

  const ICONS = {
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
    github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.1-1.3-.3-2.5-1-3.5.3-1.2.3-2.4 0-3.5 0 0-1 0-3 1.5a14 14 0 0 0-8 0C6 2 5 2 5 2c-.3 1.2-.3 2.4 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.4.5-.7 1-.9 1.7-.2.6-.2 1.2-.1 1.8v4"/><path d="M9 18c-4.5 2-5-2-7-2"/>',
    link: '<path d="M7 17 17 7M8 7h9v9"/>',
  };

  /* Looks in lib/themes.css; "" is the default look of lib/style.css. */
  const THEMES = { "": "Modern (default)", classic: "Classic (serif)", swiss: "Swiss (minimal)" };

  const SECTIONS = ["contact", "core_skills", "tools", "languages", "experience", "education", "competences", "publications"];

  const DEFAULT_LAYOUT = {
    side: ["contact", "core_skills", "tools", "languages"],
    main: ["experience", "education", "competences", "publications"],
  };

  const DEFAULT_TITLES = {
    contact: "Contact", core_skills: "Core skills", tools: "Tools", languages: "Languages",
    experience: "Experience", education: "Education", competences: "Competences", publications: "Publications",
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  /* Escape, then apply **bold** and [label](url). */
  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => `<a href="${u}">${t}</a>`);
  }

  function icon(name, cls) {
    const body = ICONS[name];
    if (!body) return "";
    return `<svg class="${cls || "icon"}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ` +
      `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  /* ---- small HTML helpers that know about edit mode ---- */

  function field(ctx, path, value, tag, cls, placeholder) {
    tag = tag || "span";
    const c = cls ? ` class="${cls}"` : "";
    const p = ctx.edit ? ` data-path="${path}" data-ph="${esc(placeholder || "")}"` : "";
    return `<${tag}${c}${p}>${inline(value)}</${tag}>`;
  }

  function itemAttrs(ctx, path, obj) {
    let s = ctx.edit ? ` data-item="${path}"` : "";
    if (obj && typeof obj === "object" && obj.page_break_before) s += ' data-break="1"';
    return s;
  }

  const isHex = (s) => /^#[0-9a-f]{3,8}$/i.test(s || "");
  const orgStyle = (c) => (isHex(c) ? `--org: ${c}` : "");

  function linkOrSpan(url, inner, cls, style) {
    const c = (cls ? ` class="${cls}"` : "") + (style ? ` style="${esc(style)}"` : "");
    return url ? `<a${c} href="${esc(url)}">${inner}</a>` : `<span${c}>${inner}</span>`;
  }

  /* ---- sections ---- */

  /*
   * Items with "via": "<org>" belong to the entry whose org matches (e.g. consulting
   * assignments under your own company). They are drawn on a branch line that leaves the
   * parent's circle and runs alongside the main line, with a small dot per child.
   * Returns, per entry, { node: "parent" | "sub" | "pass", up, down } or null.
   */
  const norm = (s) => String(s == null ? "" : s).trim().toLowerCase();

  /* Index of the entry that entry i belongs to through "via", or -1. */
  function parentOf(list, i) {
    const e = list[i];
    if (!e || !e.via) return -1;
    return list.findIndex((x, j) => j !== i && norm(x.org) && norm(x.org) === norm(e.via));
  }

  /*
   * Display order of a list (as indices into it). Lists are written newest first; with
   * "sub_order": "parent_last" each parent is shown below its sub-entries, like a git graph
   * read newest first: the branch leaves the parent (the oldest point) and runs up through
   * its sub-entries, oldest at the bottom.
   */
  function displayOrder(list, parentLast) {
    const idx = list.map((_, i) => i);
    if (!parentLast) return idx;
    const kids = new Map();
    const isKid = idx.map((i) => {
      const p = parentOf(list, i);
      if (p < 0 || parentOf(list, p) >= 0) return false; // only one level of branching
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p).push(i);
      return true;
    });
    const out = [];
    idx.forEach((i) => {
      if (isKid[i]) return;
      if (kids.has(i)) out.push(...kids.get(i));
      out.push(i);
    });
    return out;
  }

  function branches(list) {
    const out = list.map(() => null);
    const groups = new Map();
    list.forEach((e, i) => {
      if (!e.via) return;
      const p = list.findIndex((x, j) => j !== i && norm(x.org) && norm(x.org) === norm(e.via));
      if (p < 0) return;
      if (!groups.has(p)) groups.set(p, []);
      groups.get(p).push(i);
    });
    groups.forEach((subs, p) => {
      const lo = Math.min(p, ...subs), hi = Math.max(p, ...subs);
      for (let i = lo; i <= hi; i++) {
        if (out[i] && out[i].node !== "pass") continue; // first branch wins where they overlap
        out[i] = { node: i === p ? "parent" : subs.includes(i) ? "sub" : "pass", up: i > lo, down: i < hi };
      }
    });
    return out;
  }

  function railHTML(b) {
    if (!b) return "";
    const dir = b.up && b.down ? "both" : b.up ? "up" : "down";
    if (b.node === "parent") return `<i class="rail elbow-${dir}"></i>`;
    return `<i class="rail ${dir}"></i>` + (b.node === "sub" ? '<i class="rail-dot"></i>' : "");
  }

  function assetSrc(ctx, src) {
    return /^(data:|https?:|\/)/.test(src) ? src : (ctx.base || "") + src;
  }

  /* Small square company logo in front of the organisation name. Fixed size, so it does not
     change the line height or depend on the image having loaded. */
  function logoHTML(ctx, src, after) {
    return src ? `<img class="logo${after ? " after" : ""}" src="${esc(assetSrc(ctx, src))}" alt="">` : "";
  }

  /* Organisation name with its logo before or after it: the entry's "logo_position"
     ("before" or "after") if set, otherwise the document's (default "before"). */
  function orgHTML(ctx, p, e) {
    const after = e.logo_position === "after" || (e.logo_position !== "before" && ctx.logoAfter);
    const name = field(ctx, `${p}.org`, e.org, "span", "", "Organisation");
    const logo = logoHTML(ctx, e.logo, after);
    return after ? name + logo : logo + name;
  }

  function entries(ctx, key, list) {
    const order = displayOrder(list, ctx.parentLast);
    const br = branches(order.map((i) => list[i]));
    return `<div class="timeline" data-flow>${order.map((i, n) => {
      const e = list[i];
      const p = `${key}.${i}`;
      let dates = field(ctx, `${p}.start`, e.start, "span", "", "from");
      if (e.end || ctx.edit) dates += `<span class="to">&ndash; ${field(ctx, `${p}.end`, e.end, "span", "", "to")}</span>`;
      const th = e.thesis && (e.thesis.title || e.thesis.label) ? e.thesis : null;
      let text = e.text || ctx.edit ? field(ctx, `${p}.text`, e.text, "span", "", "Description") : "";
      if (th) {
        let label = linkOrSpan(th.url, field(ctx, `${p}.thesis.label`, th.label || "Thesis", "span", "", "Thesis"));
        if (th.url) label += icon("link", "icon tiny");
        text = (e.text ? text + " &middot; " : text) + `${label}: <em>${field(ctx, `${p}.thesis.title`, th.title, "span", "", "Thesis title")}</em>`;
      }
      const b = br[n];
      return `<article class="entry${b ? " br-" + b.node : ""}${e.gap ? " gap" : ""}"${itemAttrs(ctx, p, e)}>` +
        `<div class="dates">${dates}</div><div class="body">${railHTML(b)}` +
        `<header><h3>${field(ctx, `${p}.role`, e.role, "span", "", "Role")}</h3>` +
        `${linkOrSpan(e.url, orgHTML(ctx, p, e), "org", orgStyle(e.org_color))}</header>` +
        (text ? `<p class="${th ? "thesis" : ""}">${text}</p>` : "") +
        `</div></article>`;
    }).join("")}</div>`;
  }

  const RENDERERS = {
    contact: (ctx, list) => `<ul class="contact" data-flow>${list.map((c, i) =>
      `<li${itemAttrs(ctx, `contact.${i}`, c)}>${icon(c.icon)}${linkOrSpan(c.url, field(ctx, `contact.${i}.text`, c.text, "span", "", "Text"))}</li>`).join("")}</ul>`,

    core_skills: (ctx, list) => `<ul class="skills" data-flow>${list.map((s, i) =>
      `<li${itemAttrs(ctx, `core_skills.${i}`)}>${field(ctx, `core_skills.${i}`, s, "span", "", "Skill")}</li>`).join("")}</ul>`,

    tools: (ctx, list) => `<div data-flow>${list.map((g, i) =>
      `<div class="toolgroup"${itemAttrs(ctx, `tools.${i}`, g)}><h4>${field(ctx, `tools.${i}.name`, g.name, "span", "", "Group")}</h4>` +
      `<ul class="chips">${(g.items || []).map((t, j) =>
        `<li${itemAttrs(ctx, `tools.${i}.items.${j}`)}>${field(ctx, `tools.${i}.items.${j}`, t, "span", "", "Item")}</li>`).join("")}</ul></div>`).join("")}</div>`,

    languages: (ctx, list, cv) => `<ul class="langs" data-flow>${list.map((l, i) => {
      const score = Math.max(0, Math.min(6, parseInt(l.score, 10) || 0));
      const segs = Array.from({ length: 6 }, (_, k) => `<i class="${k < score ? "on" : ""}"></i>`).join("");
      return `<li${itemAttrs(ctx, `languages.${i}`, l)}>${field(ctx, `languages.${i}.name`, l.name, "span", "lang", "Language")}` +
        `<div class="meter">${segs}</div>${field(ctx, `languages.${i}.level`, l.level, "span", "lvl", "Level")}</li>`;
    }).join("")}</ul>` + (cv.languages_note ? field(ctx, "languages_note", cv.languages_note, "p", "note") : ""),

    experience: (ctx, list) => entries(ctx, "experience", list),
    education: (ctx, list) => entries(ctx, "education", list),

    competences: (ctx, list) => `<div class="comps" data-flow>${list.map((c, i) =>
      `<div class="comp"${itemAttrs(ctx, `competences.${i}`, c)}>${field(ctx, `competences.${i}.name`, c.name, "h4", "", "Name")}` +
      `${field(ctx, `competences.${i}.text`, c.text, "p", "", "Description")}</div>`).join("")}</div>`,

    publications: (ctx, list) => `<div class="pubs" data-flow>${list.map((p, i) => {
      const k = `publications.${i}`;
      const venue = p.venue || ctx.edit ? ` &middot; <em>${field(ctx, `${k}.venue`, p.venue, "span", "", "Venue")}</em>` : "";
      return `<div class="pub"${itemAttrs(ctx, k, p)}><h4>${linkOrSpan(p.url, field(ctx, `${k}.title`, p.title, "span", "", "Title"))}</h4>` +
        `<p>${field(ctx, `${k}.authors`, p.authors, "span", "", "Authors")}${venue}</p></div>`;
    }).join("")}</div>`,
  };

  function sectionHTML(ctx, cv, key) {
    const list = cv[key] || [];
    if (!RENDERERS[key] || (!list.length && !ctx.edit)) return "";
    const title = (cv.titles && cv.titles[key]) || DEFAULT_TITLES[key];
    const h2 = ctx.edit
      ? `<h2>${field(ctx, `titles.${key}`, title, "span", "", "Title")}<button type="button" class="ed-add" data-add="${key}" title="Add an item">+</button></h2>`
      : `<h2>${esc(title)}</h2>`;
    return `<section class="sec sec-${key}" data-section="${key}">${h2}${RENDERERS[key](ctx, list, cv)}</section>`;
  }

  function headerHTML(ctx, cv) {
    let photo = "";
    if (cv.photo && cv.show_photo !== false) {
      const src = assetSrc(ctx, cv.photo);
      photo = `<img class="photo" src="${esc(src)}" alt=""${ctx.edit ? ' data-photo="1"' : ""}>`;
    }
    const t = cv.title;
    const title = Array.isArray(t)
      ? t.map((x, i) => field(ctx, `title.${i}`, x, "span", "", "Title")).join('<span class="sep"></span>')
      : field(ctx, "title", t, "span", "", "Job title");
    const profile = cv.profile || ctx.edit ? field(ctx, "profile", cv.profile, "p", "profile", "A short profile") : "";
    return `<header class="top">${photo}<div class="intro">` +
      `${field(ctx, "name", cv.name, "h1", "", "Your name")}<p class="jobtitle">${title}</p>${profile}</div></header>`;
  }

  function stampHTML(cv) {
    if (cv.show_date === false) return "";
    const d = new Date();
    return `<p class="stamp">Updated ${d.toLocaleString("en-GB", { month: "long" })} ${d.getFullYear()}</p>`;
  }

  function toNode(html) {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  /* ---- pagination ---- */

  async function render(cv, root, opts) {
    opts = opts || {};
    const ctx = { edit: !!opts.edit, base: opts.assetBase || "", logoAfter: cv.logo_position === "after",
      parentLast: cv.sub_order === "parent_last" };
    const layout = Object.assign({}, DEFAULT_LAYOUT, cv.layout || {});

    root.innerHTML = "";
    root.classList.add("cv-root", "paginating");
    [...root.classList].filter((c) => c.startsWith("theme-")).forEach((c) => root.classList.remove(c));
    if (THEMES[cv.theme]) root.classList.add("theme-" + cv.theme);
    if (cv.accent) root.style.setProperty("--accent", cv.accent);
    else root.style.removeProperty("--accent");
    if (isHex(cv.org_color)) root.style.setProperty("--org", cv.org_color);
    else root.style.removeProperty("--org");

    const pages = [];
    function page(i) {
      while (pages.length <= i) {
        const first = pages.length === 0;
        const el = document.createElement("div");
        el.className = "page" + (first ? " first" : "") + (cv.density === "compact" ? " compact" : "");
        if (first) el.appendChild(toNode(headerHTML(ctx, cv)));
        const side = document.createElement("aside");
        side.className = "side";
        const main = document.createElement("div");
        main.className = "main";
        el.append(side, main);
        root.appendChild(el);
        pages.push({ el, side, main });
      }
      return pages[i];
    }

    page(0);
    await Promise.all([...root.querySelectorAll("img")].map((img) => (img.decode ? img.decode() : Promise.resolve()).catch(() => {})));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    function flow(col, nodes) {
      let pi = 0;
      let c = page(0)[col];
      const over = () => c.scrollHeight > c.clientHeight + 1;
      const next = () => { pi += 1; c = page(pi)[col]; };

      for (const sec of nodes) {
        const fl = sec.querySelector("[data-flow]");
        if (!fl) {
          c.appendChild(sec);
          if (over() && c.children.length > 1) { sec.remove(); next(); c.appendChild(sec); }
          continue;
        }
        const kids = [...fl.children];
        kids.forEach((k) => k.remove());
        const trailing = [];
        for (let n = fl.nextSibling; n; ) { const nx = n.nextSibling; trailing.push(n); n.remove(); n = nx; }

        let part = sec, cur = fl, placed = 0;
        const newPart = () => {
          next();
          part = sec.cloneNode(false);
          part.classList.add("cont");
          cur = fl.cloneNode(false);
          part.appendChild(cur);
          c.appendChild(part);
        };

        c.appendChild(sec);
        if (!kids.length && over() && c.children.length > 1) { sec.remove(); next(); c.appendChild(sec); }
        for (const k of kids) {
          if (k.dataset.break && placed > 0) newPart();
          else if (k.dataset.break && c.children.length > 1) { part.remove(); next(); c.appendChild(part); }
          cur.appendChild(k);
          if (over()) {
            if (placed === 0) {
              if (c.children.length > 1) { part.remove(); next(); c.appendChild(part); }
            } else if (cur.children.length > 1) {
              k.remove(); newPart(); cur.appendChild(k);
            }
          }
          placed += 1;
        }
        for (const t of trailing) {
          part.appendChild(t);
          if (over() && placed > 0) { t.remove(); newPart(); part.appendChild(t); }
        }
      }
    }

    const build = (col) => layout[col].filter((k) => SECTIONS.includes(k)).map((k) => sectionHTML(ctx, cv, k)).filter(Boolean).map(toNode);
    const sideNodes = build("side");
    const mainNodes = build("main");
    const stamp = stampHTML(cv);
    if (stamp) sideNodes.push(toNode(stamp));
    const imgs = [...sideNodes, ...mainNodes].flatMap((n) => [...n.querySelectorAll("img")]);
    await Promise.all(imgs.map((img) => (img.decode ? img.decode() : Promise.resolve()).catch(() => {})));
    flow("side", sideNodes);
    flow("main", mainNodes);

    if (pages.length > 1) {
      pages.forEach((p, i) => p.el.appendChild(toNode(`<div class="folio">${i + 1} / ${pages.length}</div>`)));
    }
    root.classList.remove("paginating");
    return { pages: pages.length };
  }

  global.CVRender = { render, THEMES, inline, esc, ICONS, SECTIONS, DEFAULT_LAYOUT, DEFAULT_TITLES };
})(window);

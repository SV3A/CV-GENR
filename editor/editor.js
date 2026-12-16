/* Visual CV editor. Talks to editor.py; renders with /lib/render.js. */
(function () {
  "use strict";

  const R = window.CVRender;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];

  const cvEl = $("#cv");
  const canvas = $("#canvas");
  const itembar = $("#itembar");

  const state = {
    file: null,
    data: null,
    saved: "",          // JSON of the last saved version, for the dirty flag
    undo: [],
    redo: [],
    lastKey: null,
    lastTime: 0,
    selected: null,     // data-item path, e.g. "experience.3"
    pages: 1,
  };

  /* ---------- JSON path helpers ---------- */

  const split = (path) => path.split(".").map((k) => (/^\d+$/.test(k) ? +k : k));

  function getP(obj, path) {
    if (!path) return obj;
    return split(path).reduce((a, k) => (a == null ? a : a[k]), obj);
  }

  function setP(obj, path, value) {
    const ks = split(path);
    let a = obj;
    for (let i = 0; i < ks.length - 1; i++) {
      if (a[ks[i]] == null || typeof a[ks[i]] !== "object") a[ks[i]] = typeof ks[i + 1] === "number" ? [] : {};
      a = a[ks[i]];
    }
    a[ks[ks.length - 1]] = value;
  }

  function delP(obj, path) {
    const ks = split(path);
    const parent = getP(obj, ks.slice(0, -1).join("."));
    if (parent && typeof parent === "object") delete parent[ks[ks.length - 1]];
  }

  /* "tools.2.items.4" -> { list: "tools.2.items", index: 4, kind: "tools.items" } */
  function itemInfo(path) {
    const ks = path.split(".");
    const index = +ks.pop();
    const list = ks.join(".");
    const kind = list.replace(/\.\d+\./g, ".");
    return { list, index, kind };
  }

  const clone = (x) => JSON.parse(JSON.stringify(x));

  /* ---------- what each kind of item looks like ---------- */

  const NEW = {
    contact: () => ({ icon: "globe", text: "New contact line", url: "" }),
    core_skills: () => "New skill",
    tools: () => ({ name: "New group", items: ["Item"] }),
    "tools.items": () => "Item",
    languages: () => ({ name: "Language", level: "B1", score: 3 }),
    experience: () => ({ start: "MM/YY", end: "now", role: "New position", org: "Company", url: "", text: "What you did and achieved." }),
    education: () => ({ start: "YYYY", end: "YYYY", role: "Degree, field", org: "School", text: "" }),
    competences: () => ({ name: "Competence", text: "Description." }),
    publications: () => ({ title: "Publication title", authors: "Authors", venue: "Journal, year", url: "" }),
  };
  const NEWEST_FIRST = ["experience", "education"];

  const BREAK = ["page_break_before", "check", "Start on a new page"];
  const ENTRY = [
    ["start", "text", "From"], ["end", "text", "To"], ["role", "text", "Role / title"],
    ["org", "text", "Organisation"], ["url", "text", "Organisation link (URL)"], ["logo", "logo", "Logo (small square image)"],
    ["logo_position", "logopos", "Logo position"],
    ["org_color", "color", "Organisation name colour (hex; empty = document setting)"],
    ["text", "textarea", "Description"],
  ];
  const SCHEMA = {
    contact: [["icon", "icon", "Icon"], ["text", "text", "Text"], ["url", "text", "Link (https://, mailto:, tel:)"]],
    core_skills: [["", "text", "Skill"]],
    tools: [["name", "text", "Group name"], ["items", "lines", "Items (one per line)"], BREAK],
    "tools.items": [["", "text", "Item"]],
    languages: [["name", "text", "Language"], ["level", "text", "Level (e.g. C2)"], ["score", "score", "Bar (0 to 6)"], BREAK],
    experience: [...ENTRY, ["via", "via", "Part of (shown on a branch under that entry)"],
      ["gap", "check", "A break (leave, travel...): shown in muted text"], BREAK],
    education: [...ENTRY, ["thesis.label", "text", "Thesis label"], ["thesis.title", "textarea", "Thesis title"], ["thesis.url", "text", "Thesis link (URL)"], BREAK],
    competences: [["name", "text", "Name"], ["text", "textarea", "Description"], BREAK],
    publications: [["title", "text", "Title"], ["authors", "text", "Authors"], ["venue", "text", "Venue"], ["url", "text", "Link (URL)"], BREAK],
  };
  const KIND_NAME = {
    contact: "Contact line", core_skills: "Skill", tools: "Tool group", "tools.items": "Tool",
    languages: "Language", experience: "Position", education: "Education", competences: "Competence", publications: "Publication",
  };

  /* ---------- history ---------- */

  function mutate(fn, key) {
    const now = Date.now();
    if (!key || key !== state.lastKey || now - state.lastTime > 1200) {
      state.undo.push(JSON.stringify(state.data));
      if (state.undo.length > 200) state.undo.shift();
      state.redo = [];
    }
    state.lastKey = key || null;
    state.lastTime = now;
    fn();
    updateStatus();
  }

  function undoRedo(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(state.data));
    state.data = JSON.parse(from.pop());
    state.lastKey = null;
    if (state.selected && getP(state.data, state.selected) === undefined) state.selected = null;
    render().then(() => { buildInspector(); buildDoc(); buildSections(); });
  }

  /* ---------- rendering ---------- */

  let renderSeq = 0;
  let renderTimer = null;

  async function render() {
    clearTimeout(renderTimer);
    const seq = ++renderSeq;
    const scroll = canvas.scrollTop;
    cvEl.classList.add("edit");
    const r = await R.render(state.data, cvEl, { edit: true, assetBase: "/" });
    if (seq !== renderSeq) return;
    state.pages = r.pages;
    decorate();
    canvas.scrollTop = scroll;
    updateStatus();
  }

  function renderSoon(ms) {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, ms == null ? 300 : ms);
  }

  const CE = (() => {
    const d = document.createElement("div");
    try { d.contentEditable = "plaintext-only"; } catch (e) { return "true"; }
    return d.contentEditable === "plaintext-only" ? "plaintext-only" : "true";
  })();

  function decorate() {
    $$("[data-path]", cvEl).forEach((el) => {
      el.setAttribute("contenteditable", CE);
      el.setAttribute("spellcheck", "true");
    });
    highlight();
  }

  function highlight() {
    $$(".ed-sel", cvEl).forEach((el) => el.classList.remove("ed-sel"));
    const el = state.selected && $(`[data-item="${state.selected}"]`, cvEl);
    if (el) el.classList.add("ed-sel");
    placeItembar(el);
  }

  function placeItembar(el) {
    if (!el) { itembar.hidden = true; return; }
    const info = itemInfo(state.selected);
    const list = getP(state.data, info.list) || [];
    const item = list[info.index];
    const flowItem = typeof item === "object" && info.kind !== "tools.items";
    $('[data-act="up"]', itembar).disabled = info.index === 0;
    $('[data-act="down"]', itembar).disabled = info.index >= list.length - 1;
    $('[data-act="addchip"]', itembar).hidden = info.kind !== "tools";
    const br = $('[data-act="break"]', itembar);
    br.hidden = !flowItem;
    br.classList.toggle("on", !!(item && item.page_break_before));
    itembar.hidden = false;
    const c = canvas.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const top = r.top - c.top + canvas.scrollTop - itembar.offsetHeight - 8;
    let left = r.right - c.left + canvas.scrollLeft - itembar.offsetWidth;
    left = Math.max(4, left);
    itembar.style.top = `${Math.max(4, top)}px`;
    itembar.style.left = `${left}px`;
  }

  /* ---------- selection ---------- */

  function select(path) {
    if (path === state.selected) { highlight(); return; }
    state.selected = path;
    highlight();
    buildInspector();
    if (path) showTab("item");
  }

  /* ---------- inline editing on the page ---------- */

  const clean = (s) => s.replace(/\u00a0/g, " ").replace(/[\r\n]+/g, " ");

  cvEl.addEventListener("focusin", (e) => {
    const el = e.target.closest("[data-path]");
    if (!el) return;
    const raw = getP(state.data, el.dataset.path);
    const text = raw == null ? "" : String(raw);
    if (el.textContent !== text) el.textContent = text; // show **bold** / [link](url) source while editing
    const item = el.closest("[data-item]");
    if (item) select(item.dataset.item);
  });

  cvEl.addEventListener("input", (e) => {
    const el = e.target.closest("[data-path]");
    if (!el) return;
    const path = el.dataset.path;
    const value = clean(el.textContent);
    mutate(() => setP(state.data, path, value), "f:" + path);
  });

  cvEl.addEventListener("focusout", (e) => {
    const el = e.target.closest("[data-path]");
    if (!el) return;
    const raw = getP(state.data, el.dataset.path);
    const trimmed = typeof raw === "string" ? raw.trim() : raw;
    if (trimmed !== raw) setP(state.data, el.dataset.path, trimmed);
    el.innerHTML = R.inline(trimmed == null ? "" : trimmed);
    const to = e.relatedTarget;
    if (to && to.closest && to.closest("[data-path]") && cvEl.contains(to)) {
      renderSoon(1500); // still typing elsewhere on the page; repaginate shortly
      return;
    }
    render().then(buildInspector);
    buildDoc();
  });

  cvEl.addEventListener("keydown", (e) => {
    const el = e.target.closest("[data-path]");
    if (!el) return;
    if (e.key === "Enter") { e.preventDefault(); el.blur(); }
    if (e.key === "Escape") { e.preventDefault(); el.blur(); }
  });

  cvEl.addEventListener("paste", (e) => {
    const el = e.target.closest("[data-path]");
    if (!el || CE === "plaintext-only") return;
    e.preventDefault();
    document.execCommand("insertText", false, clean(e.clipboardData.getData("text/plain")));
  });

  cvEl.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (a) e.preventDefault();
    const add = e.target.closest(".ed-add");
    if (add) { addItem(add.dataset.add); return; }
    if (e.target.closest("img[data-photo]")) { showTab("doc"); $("#photofile").click(); return; }
    const item = e.target.closest("[data-item]");
    select(item ? item.dataset.item : null);
  });

  canvas.addEventListener("click", (e) => {
    if (e.target === canvas || e.target === cvEl) select(null);
  });

  /* ---------- item operations ---------- */

  function listOf(path) {
    let list = getP(state.data, path);
    if (!Array.isArray(list)) { list = []; setP(state.data, path, list); }
    return list;
  }

  function focusFirstField(path) {
    const el = $(`[data-item="${path}"]`, cvEl);
    if (!el) return;
    el.classList.add("ed-new");
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const f = el.matches("[data-path]") ? el : $("[data-path]", el);
    if (f) {
      f.focus();
      const range = document.createRange();
      range.selectNodeContents(f);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  function addItem(kind, listPath, at) {
    listPath = listPath || kind;
    mutate(() => {
      const list = listOf(listPath);
      if (at == null) at = NEWEST_FIRST.includes(kind) ? 0 : list.length;
      list.splice(at, 0, NEW[kind]());
    });
    const path = `${listPath}.${at}`;
    state.selected = path;
    render().then(() => { buildInspector(); focusFirstField(path); });
    showTab("item");
  }

  function itemAction(act) {
    if (!state.selected) return;
    const info = itemInfo(state.selected);
    const list = listOf(info.list);
    const i = info.index;
    let sel = state.selected;
    if (act === "add") return addItem(info.kind, info.list, i + 1);
    if (act === "addchip") return addItem("tools.items", `${state.selected}.items`);
    mutate(() => {
      if (act === "up" && i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; sel = `${info.list}.${i - 1}`; }
      if (act === "down" && i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; sel = `${info.list}.${i + 1}`; }
      if (act === "dup") { list.splice(i + 1, 0, clone(list[i])); sel = `${info.list}.${i + 1}`; }
      if (act === "del") { list.splice(i, 1); sel = null; }
      if (act === "break" && list[i] && typeof list[i] === "object") {
        if (list[i].page_break_before) delete list[i].page_break_before;
        else list[i].page_break_before = true;
      }
    });
    state.selected = sel;
    render().then(buildInspector);
  }

  itembar.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus where it is
  itembar.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (b) itemAction(b.dataset.act);
  });

  /* ---------- side panel ---------- */

  function showTab(name) {
    $$(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    $$(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + name));
  }
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));

  function esc(s) { return R.esc(s); }

  function fieldHTML(id, type, label, value, extra) {
    if (type === "textarea" || type === "lines") {
      return `<label class="fld"><span>${label}</span><textarea data-k="${id}" data-type="${type}">${esc(value)}</textarea></label>`;
    }
    if (type === "check") {
      return `<label class="fld check"><input type="checkbox" data-k="${id}" data-type="check"${value ? " checked" : ""}><span>${label}</span></label>`;
    }
    if (type === "score") {
      return `<label class="fld"><span>${label}: <b data-out="${id}">${value || 0}</b></span><input type="range" min="0" max="6" step="1" value="${value || 0}" data-k="${id}" data-type="score"></label>`;
    }
    if (type === "via") {
      const opts = (extra || []).map((o) => `<option${o === value ? " selected" : ""}>${esc(o)}</option>`).join("");
      return `<label class="fld"><span>${label}</span><select data-k="${id}" data-type="via"><option value="">(nothing, a job of its own)</option>${opts}</select></label>`;
    }
    if (type === "icon") {
      const opts = Object.keys(R.ICONS).filter((k) => k !== "link").map((k) => `<option${k === value ? " selected" : ""}>${k}</option>`).join("");
      return `<label class="fld"><span>${label}</span><select data-k="${id}" data-type="icon"><option value="">(none)</option>${opts}</select></label>`;
    }
    if (type === "logopos") {
      const opts = [["", "Document setting"], ["before", "Before the company name"], ["after", "After the company name"]]
        .map(([v, t]) => `<option value="${v}"${v === value ? " selected" : ""}>${t}</option>`).join("");
      return `<label class="fld"><span>${label}</span><select data-k="${id}" data-type="text">${opts}</select></label>`;
    }
    if (type === "color") {
      // extra = the colour used when the field is empty
      const hex6 = /^#[0-9a-f]{6}$/i.test(value) ? value : extra || "#0d6e7a";
      return `<label class="fld"><span>${label}</span><div class="row">
        <input type="color" data-k="${id}" data-type="color" value="${esc(hex6)}">
        <input type="text" class="hex" data-k="${id}" data-type="color" value="${esc(value)}" placeholder="${esc(extra || "")}">
        <button type="button" data-clear="${id}">Default</button></div></label>`;
    }
    if (type === "logo") {
      const src = value ? (/^(data:|https?:|\/)/.test(value) ? value : "/" + value) : "";
      return `<div class="fld"><span>${label}</span><div class="row">
        ${src ? `<img class="logo-prev" src="${esc(src)}" alt="">` : '<div class="logo-prev"></div>'}
        <button type="button" data-logo="up">${value ? "Replace..." : "Add logo..."}</button>
        ${value ? '<button type="button" data-logo="rm" class="danger">Remove</button>' : ""}</div>
        <input type="text" data-k="${id}" data-type="text" value="${esc(value)}" placeholder="assets/logo-name.png"></div>`;
    }
    return `<label class="fld"><span>${label}</span><input type="text" data-k="${id}" data-type="text" value="${esc(value)}"></label>`;
  }

  function readInput(el) {
    const t = el.dataset.type;
    if (t === "check") return el.checked;
    if (t === "score") return +el.value;
    if (t === "color") {
      // Keep the picker and the hex box in step; returns "#rrggbb" style text or "".
      let v = el.value.trim();
      if (v && !v.startsWith("#")) v = "#" + v;
      const other = el.closest(".row").querySelector(el.type === "color" ? "input.hex" : "input[type=color]");
      if (el.type === "color" || /^#[0-9a-f]{6}$/i.test(v)) other.value = v;
      return v;
    }
    if (t === "lines") return el.value.split("\n").map((s) => s.trim()).filter(Boolean);
    return el.value;
  }

  function buildInspector() {
    const box = $("#tab-item");
    const path = state.selected;
    if (!path || getP(state.data, path) === undefined) {
      box.innerHTML = '<p class="empty">Nothing selected. Click an item on the page (a position, a skill, a language...) to edit all of its fields here.</p>';
      return;
    }
    const info = itemInfo(path);
    const item = getP(state.data, path);
    const schema = SCHEMA[info.kind] || [];
    box.innerHTML = `<h3>${KIND_NAME[info.kind] || "Item"} ${info.index + 1}</h3>` +
      schema.map(([k, type, label]) => {
        let v = k ? getP(item, k) : item;
        if (type === "lines") v = (v || []).join("\n");
        let extra;
        if (type === "via") {
          const orgs = (getP(state.data, info.list) || []).filter((x, j) => j !== info.index && x && x.org && !x.via).map((x) => x.org);
          extra = [...new Set(orgs)];
          if (v && !extra.includes(v)) extra.push(v);
        }
        if (type === "color") extra = state.data.org_color || state.data.accent || "#0d6e7a";
        return fieldHTML(k, type, label, v == null ? "" : v, extra);
      }).join("") +
      `<div class="row">
        <button type="button" data-act="up">Move up</button>
        <button type="button" data-act="down">Move down</button>
        <button type="button" data-act="dup">Duplicate</button>
        <button type="button" data-act="del" class="danger">Delete</button>
      </div>`;
  }

  $("#tab-item").addEventListener("input", (e) => {
    const el = e.target.closest("[data-k]");
    if (!el || !state.selected) return;
    const k = el.dataset.k;
    const full = k ? `${state.selected}.${k}` : state.selected;
    const v = readInput(el);
    const out = $(`[data-out="${k}"]`);
    if (out) out.textContent = v;
    mutate(() => {
      if (v === "" || v === false) {
        if (k) delP(state.data, full); else setP(state.data, full, v);
        if (k.startsWith("thesis.")) {
          const th = getP(state.data, `${state.selected}.thesis`);
          if (th && !Object.keys(th).length) delP(state.data, `${state.selected}.thesis`);
        }
      } else setP(state.data, full, v);
    }, "i:" + full);
    renderSoon(el.tagName === "SELECT" || (el.tagName === "INPUT" && el.type !== "text") ? 0 : 300);
  });
  $("#tab-item").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (b) itemAction(b.dataset.act);
    const c = e.target.closest("button[data-clear]");
    if (c && state.selected) { mutate(() => delP(state.data, `${state.selected}.${c.dataset.clear}`)); render(); buildInspector(); }
    const l = e.target.closest("button[data-logo]");
    if (l && state.selected) {
      if (l.dataset.logo === "up") $("#logofile").click();
      else { mutate(() => delP(state.data, `${state.selected}.logo`)); render(); buildInspector(); }
    }
  });

  $("#logofile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    const path = state.selected;
    if (!f || !path) return;
    const ext = (f.name.match(/\.(jpe?g|png|webp|gif|svg)$/i) || [".png"])[0].toLowerCase();
    const base = "logo-" + (f.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "company");
    try {
      const res = await api(`/api/asset?name=${encodeURIComponent(base + ext)}`, { method: "POST", body: f });
      mutate(() => setP(state.data, `${path}.logo`, res.path));
      await render();
      buildInspector();
      toast("Logo added. It is saved in " + res.path);
    } catch (err) { toast(err.message, true); }
  });

  /* Document tab: name, title, profile, photo, look */

  function buildDoc() {
    const d = state.data;
    const box = $("#tab-doc");
    const title = Array.isArray(d.title) ? d.title.join(" | ") : d.title || "";
    const photoSrc = d.photo ? (/^(data:|https?:|\/)/.test(d.photo) ? d.photo : "/" + d.photo) : "";
    box.innerHTML =
      fieldHTML("name", "text", "Name", d.name || "") +
      fieldHTML("title", "text", "Job title (use | to split into parts)", title) +
      fieldHTML("profile", "textarea", "Profile", d.profile || "") +
      `<div class="fld"><span>Photo</span><div class="row">
         ${photoSrc ? `<img class="photo-prev" src="${esc(photoSrc)}" alt="">` : '<div class="photo-prev"></div>'}
         <button type="button" data-doc="photo">${d.photo ? "Replace..." : "Add photo..."}</button>
         ${d.photo ? '<button type="button" data-doc="nophoto" class="danger">Remove</button>' : ""}
       </div></div>` +
      fieldHTML("show_photo", "check", "Show photo", d.show_photo !== false) +
      `<label class="fld"><span>Style</span><select data-k="theme" data-type="text">${Object.entries(R.THEMES)
         .map(([v, t]) => `<option value="${v}"${(d.theme || "") === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>` +
      `<label class="fld"><span>Accent colour</span><div class="row">
         <input type="color" data-k="accent" data-type="text" value="${esc(d.accent || "#0d6e7a")}">
         <button type="button" data-doc="noaccent">Default</button></div></label>` +
      fieldHTML("org_color", "color", "Company name colour (hex; empty = accent colour)", d.org_color || "", d.accent || "#0d6e7a") +
      `<label class="fld"><span>Order of entries under a parent ("Part of")</span><select data-k="sub_order" data-type="text">
         <option value=""${d.sub_order !== "parent_last" ? " selected" : ""}>Parent on top, branch below</option>
         <option value="parent_last"${d.sub_order === "parent_last" ? " selected" : ""}>Parent at the bottom, branch going up (like a git graph)</option>
       </select></label>` +
      `<label class="fld"><span>Company logos</span><select data-k="logo_position" data-type="text">
         <option value=""${d.logo_position !== "after" ? " selected" : ""}>Before the company name</option>
         <option value="after"${d.logo_position === "after" ? " selected" : ""}>After the company name</option>
       </select></label>` +
      `<label class="fld"><span>Density</span><select data-k="density" data-type="text">
         <option value=""${d.density !== "compact" ? " selected" : ""}>Normal</option>
         <option value="compact"${d.density === "compact" ? " selected" : ""}>Compact (fits more on a page)</option>
       </select></label>` +
      fieldHTML("show_date", "check", 'Show "Updated <month> <year>"', d.show_date !== false) +
      fieldHTML("languages_note", "text", "Note under languages", d.languages_note || "");
  }

  $("#tab-doc").addEventListener("input", (e) => {
    const el = e.target.closest("[data-k]");
    if (!el) return;
    const k = el.dataset.k;
    let v = readInput(el);
    mutate(() => {
      if (k === "title") {
        const parts = v.split("|").map((s) => s.trim()).filter(Boolean);
        state.data.title = parts.length > 1 ? parts : parts[0] || "";
      } else if (k === "show_photo" || k === "show_date") {
        if (v) delete state.data[k]; else state.data[k] = false;
      } else if (v === "") delete state.data[k];
      else state.data[k] = v;
    }, "d:" + k);
    renderSoon(el.tagName === "SELECT" || el.type === "checkbox" ? 0 : 250);
  });

  $("#tab-doc").addEventListener("click", (e) => {
    const c = e.target.closest("button[data-clear]");
    if (c) { mutate(() => delete state.data[c.dataset.clear]); render(); buildDoc(); return; }
    const b = e.target.closest("button[data-doc]");
    if (!b) return;
    const act = b.dataset.doc;
    if (act === "photo") $("#photofile").click();
    if (act === "nophoto") { mutate(() => delete state.data.photo); render(); buildDoc(); }
    if (act === "noaccent") { mutate(() => delete state.data.accent); render(); buildDoc(); }

  });

  $("#photofile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const ext = (f.name.match(/\.(jpe?g|png|webp|gif)$/i) || [".jpg"])[0].toLowerCase();
    const base = (f.name.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "photo");
    try {
      const res = await api(`/api/asset?name=${encodeURIComponent(base + ext)}`, { method: "POST", body: f });
      mutate(() => { state.data.photo = res.path; delete state.data.show_photo; });
      await render();
      buildDoc();
      toast("Photo added. It is saved in " + res.path);
    } catch (err) { toast(err.message, true); }
  });

  /* Sections tab: which column, which order, titles */

  function layout() {
    const l = Object.assign({}, R.DEFAULT_LAYOUT, state.data.layout || {});
    return { side: [...l.side], main: [...l.main] };
  }

  function buildSections() {
    const l = layout();
    const titles = state.data.titles || {};
    const used = new Set([...l.side, ...l.main]);
    const hidden = R.SECTIONS.filter((k) => !used.has(k));
    const row = (col, k, i, n) => `<li>
        <input type="text" data-title="${k}" value="${esc(titles[k] || R.DEFAULT_TITLES[k])}" title="Section title">
        <button type="button" data-sec="up" data-col="${col}" data-key="${k}" ${i === 0 ? "disabled" : ""} title="Move up">Up</button>
        <button type="button" data-sec="down" data-col="${col}" data-key="${k}" ${i === n - 1 ? "disabled" : ""} title="Move down">Down</button>
        <button type="button" data-sec="move" data-col="${col}" data-key="${k}" title="Move to the other column">${col === "side" ? "To main" : "To side"}</button>
        <button type="button" data-sec="hide" data-col="${col}" data-key="${k}" class="danger" title="Hide this section">Hide</button>
      </li>`;
    const list = (col) => l[col].length ? l[col].map((k, i) => row(col, k, i, l[col].length)).join("") : '<li class="none">(empty)</li>';
    $("#tab-sections").innerHTML =
      `<h3>Sidebar</h3><ul class="sec-list">${list("side")}</ul>` +
      `<h3>Main column</h3><ul class="sec-list">${list("main")}</ul>` +
      `<h3>Hidden</h3><ul class="sec-list">${hidden.length ? hidden.map((k) => `<li>
          <span style="flex:1">${esc(titles[k] || R.DEFAULT_TITLES[k])}</span>
          <button type="button" data-sec="show" data-col="side" data-key="${k}">Show in side</button>
          <button type="button" data-sec="show" data-col="main" data-key="${k}">Show in main</button>
        </li>`).join("") : '<li class="none">(none)</li>'}</ul>` +
      '<p class="empty">Hidden sections keep their content; it is just left out of the CV.</p>';
  }

  $("#tab-sections").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-sec]");
    if (!b) return;
    const { sec: act, col, key } = b.dataset;
    const l = layout();
    const other = col === "side" ? "main" : "side";
    const arr = l[col];
    const i = arr.indexOf(key);
    mutate(() => {
      if (act === "up" && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
      if (act === "down" && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
      if (act === "move") { arr.splice(i, 1); l[other].push(key); }
      if (act === "hide") arr.splice(i, 1);
      if (act === "show") l[col].push(key);
      state.data.layout = l;
    });
    buildSections();
    render();
  });

  $("#tab-sections").addEventListener("input", (e) => {
    const el = e.target.closest("[data-title]");
    if (!el) return;
    const k = el.dataset.title;
    mutate(() => {
      state.data.titles = state.data.titles || {};
      if (el.value.trim() && el.value.trim() !== R.DEFAULT_TITLES[k]) state.data.titles[k] = el.value;
      else delete state.data.titles[k];
    }, "t:" + k);
    renderSoon(250);
  });

  /* ---------- server ---------- */

  async function api(url, opts) {
    const res = await fetch(url, opts);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `${res.status} ${res.statusText}`);
    return body;
  }

  const isDirty = () => state.data && JSON.stringify(state.data) !== state.saved;

  function updateStatus() {
    const s = $("#status");
    const dirty = isDirty();
    s.textContent = dirty ? "Unsaved changes" : "Saved";
    s.classList.toggle("dirty", dirty);
    $("#undo").disabled = !state.undo.length;
    $("#redo").disabled = !state.redo.length;
    $("#pages").textContent = `${state.pages} page${state.pages === 1 ? "" : "s"}`;
  }

  async function loadFiles(selectName) {
    const { files } = await api("/api/files");
    const sel = $("#file");
    sel.innerHTML = files.map((f) => `<option${f === selectName ? " selected" : ""}>${esc(f)}</option>`).join("");
    return files;
  }

  async function open(name) {
    const data = await api(`/api/cv?file=${encodeURIComponent(name)}`);
    state.file = name;
    state.data = data;
    state.saved = JSON.stringify(data);
    state.undo = [];
    state.redo = [];
    state.selected = null;
    history.replaceState(null, "", `?file=${encodeURIComponent(name)}`);
    $("#file").value = name;
    await render();
    buildInspector();
    buildDoc();
    buildSections();
  }

  async function save(name) {
    name = name || state.file;
    await api(`/api/cv?file=${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.data),
    });
    state.saved = JSON.stringify(state.data);
    if (name !== state.file) {
      state.file = name;
      await loadFiles(name);
      history.replaceState(null, "", `?file=${encodeURIComponent(name)}`);
    }
    updateStatus();
    toast(`Saved ${name}`);
  }

  function commitFocused() {
    const a = document.activeElement;
    if (a && a.closest && a.closest("[data-path]")) a.blur();
  }

  $("#save").addEventListener("click", () => { commitFocused(); save().catch((e) => toast(e.message, true)); });

  $("#saveas").addEventListener("click", () => {
    commitFocused();
    let name = prompt("Save a copy as (file name in the project folder):", state.file.replace(/\.json$/, "") + "-copy.json");
    if (!name) return;
    name = name.trim();
    if (!/\.json$/i.test(name)) name += ".json";
    save(name).catch((e) => toast(e.message, true));
  });

  $("#file").addEventListener("change", (e) => {
    const name = e.target.value;
    if (isDirty() && !confirm(`Discard unsaved changes to ${state.file}?`)) { e.target.value = state.file; return; }
    open(name).catch((err) => toast(err.message, true));
  });

  $("#undo").addEventListener("click", () => undoRedo(state.undo, state.redo));
  $("#redo").addEventListener("click", () => undoRedo(state.redo, state.undo));

  $("#export").addEventListener("click", async () => {
    commitFocused();
    try {
      const r = await api(`/api/export?file=${encodeURIComponent(state.file)}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(state.data),
      });
      toast(`Exported to ${r.html}`);
    } catch (e) { toast(e.message, true); }
  });

  /* Print the clean (non-edit) rendering, then go back to editing. */
  $("#print").addEventListener("click", async () => {
    commitFocused();
    select(null);
    cvEl.classList.remove("edit");
    await R.render(state.data, cvEl, { edit: false, assetBase: "/" });
    window.print();
    render();
  });

  document.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable]");
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      commitFocused();
      save().catch((err) => toast(err.message, true));
    } else if (mod && e.key.toLowerCase() === "z" && !typing) {
      e.preventDefault();
      if (e.shiftKey) undoRedo(state.redo, state.undo); else undoRedo(state.undo, state.redo);
    } else if (e.key === "Escape" && !typing) {
      select(null);
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ""; }
  });
  window.addEventListener("resize", () => highlight());

  let toastTimer;
  function toast(msg, err) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.toggle("err", !!err);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), err ? 6000 : 3000);
  }

  /* ---------- start ---------- */

  (async function start() {
    try {
      const want = new URLSearchParams(location.search).get("file");
      const files = await loadFiles();
      const name = files.includes(want) ? want : files.includes("cv.json") ? "cv.json" : files[0];
      if (!name) throw new Error("No .json data files found in the project folder.");
      await open(name);
    } catch (e) {
      toast(e.message, true);
    }
  })();

  window.__editor = { state, render, select, itemAction, addItem }; // handy for debugging
})();

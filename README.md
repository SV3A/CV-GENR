# CV-GENR

Makes an A4 CV from a JSON data file, as a single self-contained HTML file you can open, print or
send. Comes with a visual (WYSIWYG) editor. Needs only Python 3 and a browser: no LaTeX, no
packages, no build step.

- Edit the CV visually in the browser, or edit the JSON by hand.
- The layout flows onto as many A4 pages as the content needs.
- One renderer (`lib/render.js`) is used by both the editor and the exporter, so what you see
  in the editor is what you get.
- Three looks (default, classic, swiss), an accent colour and a compact density.

## Showcase

The same data file, [`example.json`](example.json), in each of the three looks:

| Default | Classic | Swiss |
| :---: | :---: | :---: |
| [![Default look](docs/example-default.png)](docs/example-default.png) | [![Classic look](docs/example-classic.png)](docs/example-classic.png) | [![Swiss look](docs/example-swiss.png)](docs/example-swiss.png) |
| Default `theme` | `"theme": "classic"` | `"theme": "swiss"` |

## Quick start

Needs Python 3 and a browser. Nothing to install.

    git clone https://github.com/SV3A/CV-GENR.git
    cd CV-GENR
    cp example.json cv.json    # start from the sample
    python3 editor.py          # edit visually; opens http://127.0.0.1:8765/editor/
    python3 build.py           # cv.json -> dist/cv.html, without the editor

Without a `cv.json`, `build.py` builds `example.json` and the editor opens the first data file it
finds. Your own data files (`*.json` other than `example.json`), `assets/` and `dist/` are
listed in `.gitignore`, so a fork does not publish your CV by accident.

To get a PDF, use Print / PDF in the editor (or open the exported HTML) and Save as PDF with:
paper A4, margins none, scale 100%, background graphics on, headers and footers off. In
Firefox the page takes the paper chosen in the dialog, so pick A4 there (it may default to US
Letter, which cuts off the bottom of the page).

## The editor

    python3 editor.py                       # port 8765, opens a browser tab
    python3 editor.py --port 9000 --no-browser

The editor is a local page served by `editor.py`, which listens on 127.0.0.1 only. Stop it with
Ctrl+C.

**On the page**

- Click any text to edit it. Enter or Esc finishes. While a field is being edited it shows its
  source, so `**bold**` and `[label](url)` markup is visible and editable.
- Click an item (a position, skill, tool, language, contact line...) to select it. The dark bar
  above it has: Up, Down, Add (a new item after it), Copy, Page break (start this item on a new
  page), Delete. Tool groups also get "Add item".
- Hover a section title and click + to add an item to that section. New positions and education
  are added at the top, everything else at the bottom.
- Click the photo to replace it.

**Side panel**

- Selected: every field of the selected item, including the ones that are not visible on the
  page: links, contact icon, language bar level (0 to 6), thesis, "Part of" and "Start on a new
  page".
- Document: name, job title (use `|` to split it into parts, shown with a dot between),
  profile, photo (upload, replace, remove, show or hide), accent colour, density (Normal or
  Compact), the "Updated <month> <year>" line, and the note under languages.
- Sections: rename sections, reorder them, move them between the sidebar and the main column,
  or hide them. Hidden sections keep their content.

**Top bar**

- File: every `*.json` file in this folder. Switching asks before discarding unsaved changes.
- Save (Cmd/Ctrl+S) writes the file; the previous version is kept as `<name>.json.bak`.
- Save as... writes a copy under a new name, for example a version for one application.
- Undo / Redo: Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z (when not typing in a field).
- The page count updates as you edit.
- Export HTML writes `dist/<name>.html`. Print / PDF prints the clean CV (no editor marks).

## Command line

    python3 build.py                        # cv.json -> dist/cv.html
    python3 build.py other.json             # -> dist/other.html
    python3 build.py cv.json -o out/cv.html
    python3 build.py --no-photo             # leave out the photo
    python3 build.py --pdf                  # also write a PDF (needs Chrome, Edge, Brave or Chromium)

The output embeds the styles, the renderer, the data and the photo, and lays itself out when
opened. It works offline and can be sent as a single file.

## Data format

A data file is a JSON object. Everything except `name` is optional; an empty or missing list
leaves its section out. Text fields accept `**bold**` and `[label](url)`.

| Key | Type | Notes |
| --- | --- | --- |
| `name` | string | |
| `title` | string or list of strings | A list is shown as parts separated by a dot. |
| `profile` | string | Shown in the header. |
| `photo` | string | Path relative to the data file, e.g. `assets/photo.jpg`. |
| `show_photo` | bool | `false` hides the photo but keeps the path. |
| `contact` | list of `{icon, text, url}` | Icons: `calendar`, `pin`, `briefcase`, `phone`, `mail`, `globe`, `linkedin`, `github`. `url` can be `https:`, `mailto:` or `tel:`. |
| `core_skills` | list of strings | |
| `tools` | list of `{name, items: [strings]}` | Shown as tag groups. |
| `languages` | list of `{name, level, score}` | `score` 0 to 6 fills the bar; `level` is free text, e.g. `C2`. |
| `languages_note` | string | Small note under the languages. |
| `experience` | list of entries | See below. |
| `education` | list of entries | See below. |
| `competences` | list of `{name, text}` | |
| `publications` | list of `{title, authors, venue, url}` | |
| `layout` | `{side: [...], main: [...]}` | Section order per column. Section keys: `contact`, `core_skills`, `tools`, `languages`, `experience`, `education`, `competences`, `publications`. A key in neither list is hidden. |
| `titles` | object | Section title overrides, e.g. `{"experience": "Working experience"}`. |
| `theme` | `"classic"` or `"swiss"` | Another look (see `lib/themes.css`). Leave out for the default. |
| `density` | `"compact"` | Smaller text and spacing. |
| `accent` | colour | e.g. `"#0d6e7a"` (the default). |
| `sub_order` | `"parent_last"` | Show each parent below the entries that belong to it (`via`), so the branch leaves the parent and runs up through them, like a git graph. Entries keep their written (newest first) order. |
| `logo_position` | `"after"` | Show entry logos after the organisation name instead of before it (the default). |
| `org_color` | hex colour | Colour of the organisation names in experience and education, e.g. `"#14232f"`. Default: the accent colour. |
| `show_date` | bool | `false` hides the "Updated <month> <year>" line. |

Entries (experience and education):

| Key | Notes |
| --- | --- |
| `start`, `end` | Free text, e.g. `04/25`, `now`, `Est. 2022`. `end` is optional; without it only `start` is shown. |
| `role`, `org`, `url` | Title, organisation, and an optional link on the organisation. |
| `logo` | Optional small square logo shown before the organisation, e.g. `assets/logo-acme.png`. Upload one from the editor (Selected tab) or put the file in `assets/`. |
| `text` | Description. |
| `thesis` | Education only: `{label, title, url}`, shown after the text. |
| `logo_position` | `"before"` or `"after"`: where this entry's logo goes; overrides the document's `logo_position`. |
| `org_color` | Optional hex colour for this entry's organisation name; overrides the document's `org_color`. |
| `gap` | `true` marks a break, such as parental leave: shown in muted text. |
| `via` | The `org` of another entry in the same list that this one belongs to. Drawn as a branch. |

Any item in a list can also have `"page_break_before": true`.

## Files

| Path | What it is |
| --- | --- |
| `cv.json` | Your CV content (add more `*.json` files for other versions). Not tracked. |
| `example.json` | The sample CV shown above. |
| `editor.py` | Local server for the editor (stdlib only). |
| `build.py` | Command-line exporter (stdlib only); `editor.py` uses it for Export HTML. |
| `lib/render.js` | The renderer and paginator, shared by the editor and exported files. |
| `lib/style.css` | The look of the CV. Colours are CSS variables at the top. |
| `lib/themes.css` | Alternative looks (`theme`), each a set of overrides of `style.css`. |
| `editor/` | The editor page (`index.html`, `editor.js`, `editor.css`). |
| `assets/` | Photos and logos. Uploads from the editor are saved here. Not tracked. |
| `dist/` | Exported CVs. Not tracked. |
| `docs/` | The screenshots in this README. |

The editor's server can only read and write `*.json` files in this folder, images in `assets/`,
and exports in `dist/`.

## License

[MIT](LICENSE).

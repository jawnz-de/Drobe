// Team-Seite, Bereich Ideen: Sammlung mit Ordnern (Datenbank: Migrationen 0073 und 0077)
(() => {
  const { el, btn, when, toast, call, person, avatar, marked } = Team;
  const STORE = 'jawnz-team-ideas';
  const view = { folder: '', archive: false }; // folder: '' alle, 'none' ohne Ordner, sonst Kennung
  try { Object.assign(view, JSON.parse(localStorage.getItem(STORE)) || {}); } catch (e) { /* Standardansicht */ }
  const remember = () => { try { localStorage.setItem(STORE, JSON.stringify(view)); } catch (e) { /* egal */ } };
  let ideas = [], folders = [], root = null;

  const rows = async (query) => { const { data, error } = await query; if (error) throw error; return data; };
  const folderName = (id) => (folders.find((f) => f.id === id) || {}).name || '';
  const loadFolders = async () => { folders = await rows(Team.sb.from('team_folder').select('id, name').order('created_at').order('name')); };
  async function load() {
    const q = Team.sb.from('team_idea').select('*, team_idea_person(user_id), team_idea_task(task_id)');
    [ideas] = await Promise.all([
      rows(view.archive ? q.not('archived_at', 'is', null).order('archived_at', { ascending: false }).limit(300) : q.is('archived_at', null).order('created_at', { ascending: false })),
      loadFolders(),
    ]);
  }
  const inFolder = (i, f) => !f || (f === 'none' ? !i.folder : i.folder === f);

  // Eine eingebettete Zeile kommt je nach Schlüssel einzeln oder als Liste
  const first = (x) => (Array.isArray(x) ? x[0] : x) || null;
  function people(i) {
    const box = el('div', 'ideapeople');
    for (const { user_id: id } of i.team_idea_person || []) {
      const p = person(id); const one = el('span', 'assignee'); one.append(avatar(p, 'mini'), el('span', 'small', p.username)); box.append(one);
    }
    return box;
  }
  async function toTask(id) {
    const r = await call('team_idea_to_task', { p_id: id });
    if (r.failed) return;
    if (r.data.new) toast('Als Aufgabe unter „Offen“ angelegt.');
    document.getElementById('sheet').close();
    await Team.go('todos');
    await Team.openTask(r.data.id);
  }

  async function newFolder() {
    const name = (window.prompt('Name des neuen Ordners') || '').trim(); if (!name) return null;
    const r = await call('team_folder_add', { p_name: name }); if (r.failed) return null;
    await loadFolders();
    return r.data.id;
  }

  function card(i) {
    const p = person(i.created_by, i.created_by_name);
    const c = el('article', 'idea'); c.dataset.color = p.color || ''; c.dataset.id = i.id;
    c.append(el('div', 'tasktitle', i.title));
    if (i.body && i.body.trim() !== i.title) c.append(el('div', 'excerpt muted', i.body));
    if (i.folder && !view.folder) c.append(el('span', 'tag', folderName(i.folder)));
    if (first(i.team_idea_task)) c.append(el('span', 'tag', '✓ Als To-do angelegt'));
    c.append(people(i));
    const by = el('div', 'muted byline', 'von ' + p.username + ', ' + when(i.created_at));
    if (i.edited_at) by.append(' · bearbeitet von ' + person(i.edited_by, i.edited_by_name).username + ', ' + when(i.edited_at));
    c.append(by);
    c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', 'Idee öffnen: ' + i.title);
    c.onclick = () => openIdea(i.id);
    c.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIdea(i.id); } };
    return c;
  }

  function paint() {
    if (view.folder && view.folder !== 'none' && !folders.some((f) => f.id === view.folder)) view.folder = '';
    const bar = el('div', 'toolbar');
    const chip = (id, label) => {
      const n = ideas.filter((i) => inFolder(i, id)).length;
      const b = btn(label, 'chip', () => { view.folder = id; remember(); paint(); }); b.setAttribute('aria-pressed', String(view.folder === id));
      b.append(el('span', 'n', String(n)));
      return b;
    };
    bar.append(chip('', 'Alle'), ...folders.map((f) => chip(f.id, f.name)));
    if (ideas.some((i) => !i.folder) || view.folder === 'none') bar.append(chip('none', 'Ohne Ordner'));
    bar.append(btn('+ Ordner', 'quiet', async () => { const id = await newFolder(); if (id) { view.folder = id; remember(); paint(); } }));
    const foot = el('div', 'footrow');
    const arch = btn(view.archive ? '← Zurück zu den Ideen' : 'Archiv', 'quiet', async () => { view.archive = !view.archive; remember(); await Team.draw(true); });
    foot.append(arch);
    if (!view.archive) bar.append(btn('Neue Idee', 'primary push', async () => {
      const r = await call('team_idea_create', { p_title: 'Neue Idee', p_folder: view.folder && view.folder !== 'none' ? view.folder : null });
      if (!r.failed) { await Team.draw(true); openIdea(r.data.idea.id, true); }
    }));
    const list = ideas.filter((i) => inFolder(i, view.folder));
    let body;
    if (list.length) { body = el('div', 'ideas'); body.append(...list.map(card)); }
    else body = el('p', 'empty', view.archive ? 'Hier ist nichts archiviert.' : 'In diesem Ordner liegt noch keine Idee.');
    root.replaceChildren(bar, body, foot);
  }

  async function openIdea(id, fresh) {
    let idea, on, task;
    const loadLinks = async () => {
      const [a, b] = await Promise.all([
        rows(Team.sb.from('team_idea_person').select('user_id').eq('idea_id', id)),
        rows(Team.sb.from('team_idea_task').select('task_id').eq('idea_id', id)),
      ]);
      on = a.map((x) => x.user_id); task = b[0] ? b[0].task_id : null;
    };
    try { [idea] = await rows(Team.sb.from('team_idea').select('*').eq('id', id)); await loadFolders(); await loadLinks(); }
    catch (e) { console.error(e); toast('Die Idee konnte nicht geladen werden.', true); return; }
    if (!idea) { toast('Die Idee gibt es nicht mehr.', true); return; }
    const box = el('div', 'sheet'), meta = el('div');
    const drawMeta = (i) => meta.replaceChildren(marked({ by: i.created_by, byName: i.created_by_name, at: i.created_at, editedAt: i.edited_at, editedBy: i.edited_by, editedByName: i.edited_by_name }));
    const form = Team.autosave({
      row: idea, onRow: (i) => { idea = i; drawMeta(i); },
      store: (name, value, base) => call('team_idea_update', { p_id: id, p_patch: { [name]: value }, p_base: { [name]: base } }),
      asValue: (name, raw) => (name === 'title' ? raw.trim() : name === 'body' ? raw : raw || null),
      readable: (name, v) => (name === 'folder' ? folderName(v) || 'ohne Ordner' : v || 'nichts'),
    });
    const title = el('input', 'titleinput'); title.maxLength = 200;
    const text = el('textarea', 'ideatext'); text.maxLength = 10000; text.placeholder = 'Beschreib die Idee';
    const folder = el('select');
    const fill = () => { folder.replaceChildren(...[['', 'Ohne Ordner'], ...folders.map((f) => [f.id, f.name])].map(([v, l]) => { const o = el('option', null, l); o.value = v; return o; })); };
    fill();
    const folderField = form.field('folder', 'Ordner', folder);
    const addFolder = btn('+ Ordner', 'quiet', async () => { const nid = await newFolder(); if (!nid) return; fill(); folder.value = nid; form.save('folder'); });
    // Wer ist dabei: antippen trägt ein oder aus
    const who = el('div', 'row');
    const drawWho = () => {
      const list = [...Team.state.members.map((m) => m.id), ...on.filter((u) => !Team.state.members.some((m) => m.id === u))];
      who.replaceChildren(...list.map((u) => {
        const p = person(u), there = on.includes(u);
        const b = btn('', 'chip', async () => {
          b.disabled = true;
          await call('team_idea_person_set', { p_idea: id, p_user: u, p_on: !there });
          try { await loadLinks(); } catch (e) { console.error(e); toast('Neu laden hat nicht geklappt.', true); }
          drawWho();
        });
        b.setAttribute('aria-pressed', String(there)); b.append(avatar(p, 'mini'), el('span', null, p.username));
        return b;
      }));
    };
    drawWho();
    const whoBox = el('div', 'field'); whoBox.append(el('span', 'label', 'Wer ist dabei?'), who);
    const make = btn('', 'primary make', async () => { if (await form.flush()) await toTask(id); else toast('Es gibt noch Ungespeichertes. Bitte oben entscheiden.', true); });
    const drawMake = () => { make.textContent = task ? 'Zur Aufgabe →' : 'Als To-do anlegen'; };
    drawMake();
    const close = async () => {
      if (box.contains(document.activeElement)) document.activeElement.blur();
      if (!(await form.flush())) { toast('Es gibt noch Ungespeichertes. Bitte oben entscheiden.', true); return; }
      document.getElementById('sheet').close(); Team.draw(true);
    };
    const head = el('div', 'sheethead'); head.append(el('h2', null, 'Idee'), btn('Schließen', 'push', close));
    const archive = btn(idea.archived_at ? 'Aus dem Archiv holen' : 'Ins Archiv', 'quiet', async () => {
      if (!idea.archived_at && !window.confirm('Idee ins Archiv legen? Dort kannst du sie jederzeit zurückholen.')) return;
      if (!(await form.flush())) return;
      if ((await call('team_idea_archive', { p_id: id, p_archived: !idea.archived_at }, idea.archived_at ? 'Idee zurückgeholt.' : 'Idee archiviert.')).failed) return;
      document.getElementById('sheet').close(); Team.draw(true);
    });
    box.append(head, form.field('title', '', title), meta, folderField, addFolder, form.field('body', 'Text', text), whoBox, make, archive);
    drawMeta(idea);
    Team.openSheet(box, close);
    if (fresh) { title.focus(); title.select(); } else head.querySelector('button').focus();
  }

  Team.openIdea = openIdea;
  Team.PAGES.ideen = {
    title: 'Ideen', order: 3, wide: true,
    async render(box) { await load(); root = box; paint(); },
  };
})();

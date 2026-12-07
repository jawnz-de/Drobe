// Vorschläge beim Tippen eines Benutzernamens (Team-Seite und Verwaltung); je genauer, desto weniger Treffer.
function suggestUsers(input, sb, pick) {
  const box = document.createElement('div'); box.className = 'suggest'; box.hidden = true; box.setAttribute('role', 'listbox');
  const wrap = document.createElement('div'); wrap.className = 'suggestwrap';
  input.replaceWith(wrap); wrap.append(input, box);
  input.autocomplete = 'off'; input.autocapitalize = 'none'; input.spellcheck = false;
  let timer = 0, turn = 0, at = -1;
  const close = () => { clearTimeout(timer); turn++; box.hidden = true; at = -1; };
  const choose = (name) => { input.value = name; close(); if (pick) pick(name); };
  const mark = (i) => { at = i; [...box.children].forEach((b, n) => b.setAttribute('aria-selected', String(n === i))); };
  input.addEventListener('input', () => {
    close();
    const q = input.value.trim().toLowerCase(); if (!q) return;
    const mine = turn;
    timer = setTimeout(async () => {
      const { data, error } = await sb.rpc('search_profiles', { p_query: q });
      if (error || mine !== turn) return;
      const names = (data || []).slice().sort((a, b) => (b.startsWith(q) - a.startsWith(q)) || a.localeCompare(b)).slice(0, 6);
      box.replaceChildren(...names.map((name) => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.setAttribute('role', 'option');
        b.onpointerdown = (e) => e.preventDefault(); // sonst schließt die Liste, bevor der Klick ankommt
        b.onclick = () => choose(name);
        return b;
      }));
      box.hidden = !names.length; if (names.length) mark(0);
    }, 150);
  });
  input.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    const n = box.children.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark((at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); choose(box.children[at].textContent); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  input.addEventListener('blur', close);
  return wrap;
}

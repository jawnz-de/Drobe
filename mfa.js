// Zwei-Faktor (Authenticator-App) für Verwaltung und Team-Seite. Beide teilen sich die Sitzung:
// einmal mit Code angemeldet gilt für beide. Der eigentliche Schutz sitzt in der Datenbank (aal2_ok, Migration 0107).
const Mfa = (() => {
  const el = (tag, attrs, text) => { const e = document.createElement(tag); Object.assign(e, attrs || {}); if (text != null) e.textContent = text; return e; };

  // Die Ansicht entsteht einmal im Seitenkörper; die Seite blendet sie mit ihrer eigenen show-Funktion ein
  function ensure() {
    if (document.getElementById('mfaView')) return;
    const s = el('section', { id: 'mfaView', className: 'login', hidden: true });
    const title = el('h1', { id: 'mfaTitle' }), text = el('p', { id: 'mfaText', className: 'muted small' });
    text.style.margin = '0 0 16px';
    const setup = el('div', { id: 'mfaSetup', hidden: true });
    const img = el('img', { id: 'mfaImg', alt: 'QR-Code für die Authenticator-App', width: 200, height: 200 });
    img.style.cssText = 'display:block;margin:0 0 12px;background:#fff;border-radius:12px';
    const hint = el('p', { className: 'muted small' }, 'Geht der Scan nicht, gib diesen Schlüssel von Hand ein:'); hint.style.margin = '0 0 4px';
    const secret = el('code', { id: 'mfaSecret' }); secret.style.cssText = 'font-size:13px;overflow-wrap:anywhere';
    const sp = el('p'); sp.append(secret);
    setup.append(img, hint, sp);
    const form = el('form', { id: 'mfaForm' }); form.style.marginTop = '16px';
    const label = el('label'); label.append('6-stelliger Code ');
    const code = el('input', { id: 'mfaCode', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6, pattern: '[0-9]{6}', required: true });
    label.append(code);
    const go = el('button', { id: 'mfaBtn', type: 'submit', className: 'primary' }, 'Bestätigen'); go.style.width = '100%';
    form.append(label, go, el('p', { id: 'mfaErr', className: 'err' }));
    form.lastChild.setAttribute('role', 'alert');
    const out = el('button', { id: 'mfaOut', type: 'button' }, 'Abbrechen und abmelden'); out.style.cssText = 'margin-top:8px;width:100%';
    s.append(title, text, setup, form, out);
    document.body.append(s);
  }

  const level = async (sb) => { const r = await sb.auth.mfa.getAuthenticatorAssuranceLevel(); if (r.error) throw r.error; return r.data; };

  // Code abfragen (hat die Person schon einen zweiten Faktor) oder einrichten. done() läuft nach richtigem Code,
  // cancel() beim Abbrechen (die Sitzung wird beendet).
  async function start(sb, o) {
    ensure();
    const $ = (id) => document.getElementById(id);
    const f = await sb.auth.mfa.listFactors();
    if (f.error) throw f.error;
    const factor = (f.data.totp || []).find((x) => x.status === 'verified');
    let id, setup = false;
    if (factor) id = factor.id;
    else {
      for (const x of (f.data.all || [])) if (x.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: x.id }); // Reste eines abgebrochenen Einrichtens
      const en = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'JAWNZ ' + Date.now(), issuer: 'JAWNZ' });
      if (en.error) throw en.error;
      id = en.data.id; setup = true;
      $('mfaImg').src = en.data.totp.qr_code; $('mfaSecret').textContent = en.data.totp.secret;
    }
    $('mfaTitle').textContent = setup ? 'Zwei-Faktor einrichten' : 'Code eingeben';
    $('mfaText').textContent = setup
      ? 'Verwaltung und Team sind nur mit einem zweiten Faktor offen. Scanne den QR-Code mit einer Authenticator-App (z. B. Passwörter-App von Apple, Google Authenticator oder 1Password) und gib den angezeigten Code ein.'
      : 'Gib den 6-stelligen Code aus deiner Authenticator-App ein.';
    $('mfaSetup').hidden = !setup; $('mfaCode').value = ''; $('mfaErr').textContent = '';
    $('mfaForm').onsubmit = async (ev) => {
      ev.preventDefault(); $('mfaErr').textContent = ''; $('mfaBtn').disabled = true;
      try {
        const r = await sb.auth.mfa.challengeAndVerify({ factorId: id, code: $('mfaCode').value.trim() });
        if (r.error) throw r.error;
        await o.done();
      } catch (e) { $('mfaErr').textContent = /rate|too many/i.test((e && e.message) || '') ? 'Zu viele Versuche. Bitte kurz warten.' : 'Der Code stimmt nicht. Probier den aktuellen Code.'; }
      $('mfaBtn').disabled = false;
    };
    $('mfaOut').onclick = o.cancel;
    o.show(); $('mfaCode').focus();
  }
  return { ensure, level, start };
})();

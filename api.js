/* Conexión de la página con Google Sheets (Apps Script).
   Ofrece la misma interfaz que usa la página: claude.use('db' | 'user' | 'downloads'). */
(() => {
  const API = (window.CONFIG && window.CONFIG.API_URL) || '';
  const ls = {
    get(k){ try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v){ try { localStorage.setItem(k, v); } catch {} },
    del(k){ try { localStorage.removeItem(k); } catch {} }
  };
  const creds = () => { try { return JSON.parse(ls.get('ic26_cred') || '{}'); } catch { return {}; } };
  const saveCred = (code, hash) => { const c = creds(); c[code] = hash; ls.set('ic26_cred', JSON.stringify(c)); };
  const auth = () => ({ admin: ls.get('ic26_admin') || undefined, students: creds() });

  async function call(body, intento = 0){
    let j;
    try {
      const r = await fetch(API, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
      j = await r.json();
    } catch {
      if (intento < 2 && ['get', 'list', 'isAdmin', 'checkPin'].includes(body.op)){ await new Promise(ok => setTimeout(ok, 700 * (intento + 1))); return call(body, intento + 1); }
      throw new Error('Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.');
    }
    if (!j.ok) throw new Error(j.error || 'No se pudo completar.');
    return j;
  }
  const snap = (id, data) => ({ id, exists: data != null, data: () => data });

  function doc(path){
    const id = path.split('/').pop();
    return {
      id, path,
      get: async () => snap(id, (await call({ op: 'get', path })).data),
      set: async data => {
        await call({ op: 'set', path, data, auth: auth() });
        if (path.startsWith('students/') && data && data.pin_hash) saveCred(id, data.pin_hash);
      },
      update: async data => { await call({ op: 'update', path, data, auth: auth() }); },
      delete: async () => { await call({ op: 'delete', path, auth: auth() }); }
    };
  }
  function collection(name, where = []){
    const get = async () => {
      const docs = (await call({ op: 'list', collection: name, where, auth: auth() })).docs.map(d => snap(d.id, d.data));
      return { docs, empty: !docs.length, size: docs.length };
    };
    return {
      doc: id => doc(name + '/' + id),
      where: (f, op, v) => collection(name, [...where, [f, v]]),
      get,
      onSnapshot(cb, onErr){
        let alive = true, last = '';
        const run = async () => {
          if (!alive) return;
          if (document.visibilityState !== 'hidden'){
            try { const q = await get(); const k = JSON.stringify(q.docs.map(d => [d.id, d.data()])); if (k !== last){ last = k; cb(q); } }
            catch (e) { onErr && onErr(e); }
          }
          if (alive) setTimeout(run, 12000);
        };
        run();
        return () => { alive = false; };
      }
    };
  }

  const db = {
    doc, collection,
    async checkPin(code, hash){
      const ok = (await call({ op: 'checkPin', code, hash })).valid;
      if (ok) saveCred(code, hash);
      return ok;
    }
  };
  const user = {
    async isOwner(){
      const k = ls.get('ic26_admin'); if (!k) return false;
      try { return (await call({ op: 'isAdmin', key: k })).admin === true; } catch { return false; }
    }
  };
  const downloads = {
    async save({ filename, data }){
      const blob = data instanceof Blob ? data : new Blob([data], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  };

  window.claude = { use: async n => n === 'downloads' ? downloads : !API ? null : n === 'db' ? db : n === 'user' ? user : null };

  /* acceso del administrador con clave */
  document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('adminLocked');
    if (!box) return;
    box.innerHTML = '<form id="admForm" class="admin-login"><p>Escribe la clave de administrador.</p>' +
      '<input id="admKey" type="password" autocomplete="current-password" placeholder="Clave de administrador" aria-label="Clave de administrador" required>' +
      '<button type="submit">Entrar</button><p class="msg" id="admMsg" role="status"></p></form>';
    document.getElementById('admForm').onsubmit = async e => {
      e.preventDefault();
      const key = document.getElementById('admKey').value.trim(), m = document.getElementById('admMsg');
      if (!API){ m.textContent = 'La base de datos aún no está conectada.'; return; }
      m.textContent = 'Verificando…';
      try {
        const ok = (await call({ op: 'isAdmin', key })).admin === true;
        if (!ok){ m.textContent = 'Clave incorrecta.'; return; }
        ls.set('ic26_admin', key); location.hash = ''; location.reload();
      } catch (err) { m.textContent = err.message; }
    };
    const panel = document.getElementById('adminPanel');
    if (panel){
      const out = document.createElement('button'); out.type = 'button'; out.className = 'secondary'; out.textContent = 'Cerrar sesión de administrador';
      out.onclick = () => { ls.del('ic26_admin'); location.reload(); };
      panel.appendChild(out);
    }
  });
})();

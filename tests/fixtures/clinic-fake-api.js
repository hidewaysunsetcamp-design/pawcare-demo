/* 病院の画面の試験用：Supabase の代わりの窓口（メモリの中だけ）。
 * 決まりは本物（supabase/migrations/0001_clinic.sql）と同じにする：
 *   版を残す／お手紙に病院だけのメモを入れない／未確認の病院は送れない／別の病院は見えない。
 * window.__fakeNet = false にすると、すべての呼び出しが Error('offline') になる。 */
(function () {
  'use strict';
  if (!/^https?:$/.test(location.protocol)) return; /* about:blank などでは何もしない */
  /* 開き直しても残るよう、タブの sessionStorage に置く */
  const S = window.__fake = JSON.parse(sessionStorage.getItem('fake.S') || 'null') || {
    users: [
      { email: 'dr@sotohira.test', password: 'pass1234', clinic: 'A', role: 'director' },
      { email: 'b@other.test', password: 'pass1234', clinic: 'B', role: 'director' },
      { email: 'staff@sotohira.test', password: 'pass1234', clinic: 'A', role: 'staff' }
    ],
    invites: [], passwordSet: [],
    clinics: { A: { id: 'A', name: '外平動物病院', verified: true }, B: { id: 'B', name: 'B動物病院', verified: false } },
    owners: [], patients: [], visits: [], versions: [], posts: [], audit: [], seq: 0
  };
  window.__fakeNet = window.__fakeNet !== false;
  let me = JSON.parse(sessionStorage.getItem('fake.me') || 'null');
  const fold = (t) => String(t || '').toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  const digits = (t) => String(t || '').replace(/[^0-9]/g, '') || null;
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
  const clone = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));
  async function gate() {
    await new Promise((r) => setTimeout(r, 10));
    if (window.__fakeNet === false) throw new Error('offline');
  }
  function clinic() {
    if (!me) throw new Error('not signed in');
    return me.clinic;
  }
  function audit(action, target) { S.audit.push({ clinic: me && me.clinic, user: me && me.email, action: action, target: String(target || '') }); }
  function curVersion(v) { return S.versions.find((x) => x.visit_id === v.id && x.version === v.current_version); }
  function myPatient(pid) {
    const p = S.patients.find((x) => x.id === pid && x.clinic === clinic() && !x.deleted_at);
    if (!p) throw new Error('patient not found');
    return p;
  }
  function checkVisit(v) {
    const len = (s) => String(s || '').length;
    if (!v.date) throw new Error('date required');
    if (len(v.symptom) > 200 || len(v.clinic_note) > 4000 || len(v.letter) > 4000) throw new Error('too long');
    const meds = (v.meds || []).filter((m) => m && String(m.name || '').trim());
    if (meds.length > 20) throw new Error('too many meds');
    meds.forEach((m) => {
      if (len(m.name) > 60 || len(m.how) > 100) throw new Error('too long');
      if (m.days !== '' && m.days != null && (+m.days < 1 || +m.days > 365)) throw new Error('med days out of range');
    });
    return { date: v.date, symptom: String(v.symptom || '').trim(), clinic_note: String(v.clinic_note || ''), letter: String(v.letter || ''),
      meds: meds.map((m) => ({ name: String(m.name).trim(), how: String(m.how || '').trim(), days: m.days ? +m.days : null })),
      next_date: v.next_date || null, next_label: String(v.next_label || '').trim() };
  }
  const api = {
    async signIn(email, password) {
      await gate();
      const u = S.users.find((x) => x.email === email && x.password === password);
      if (!u) throw new Error('Invalid login credentials');
      me = { email: u.email, clinic: u.clinic, role: u.role };
      sessionStorage.setItem('fake.me', JSON.stringify(me));
      return { email: u.email };
    },
    async signOut() { me = null; sessionStorage.removeItem('fake.me'); },
    async session() { return me ? { email: me.email } : null; },
    async me() {
      await gate();
      const c = S.clinics[clinic()];
      return { clinic_id: c.id, clinic_name: c.name, verified: c.verified, role: me.role, free_until: null };
    },
    async patients(q) {
      await gate();
      const c = clinic(); audit('list', q || '');
      const fq = fold(String(q || '').trim()), dq = digits(q);
      return S.patients.filter((p) => p.clinic === c && !p.deleted_at).map((p) => {
        const o = S.owners.find((x) => x.id === p.owner_id) || {};
        const vs = S.visits.filter((v) => v.patient_id === p.id && !v.deleted_at).map(curVersion).filter(Boolean).sort((a, b) => (a.data.date < b.data.date ? 1 : -1));
        const lv = vs[0] && vs[0].data;
        return { patient_id: p.id, owner_id: o.id, owner_name: o.name, owner_phone: o.phone, pet_name: p.name, species: p.species,
          owner_pet_count: S.patients.filter((x) => x.owner_id === p.owner_id && !x.deleted_at).length,
          last_visit: lv ? lv.date : null, last_symptom: lv ? lv.symptom : null, last_meds: lv ? lv.meds.map((m) => m.name).join('、') : null,
          linked: !!p.post_key_hash };
      }).filter((r) => !fq || fold(r.pet_name).includes(fq) || fold(r.owner_name).includes(fq) || (dq && String(r.owner_phone || '').includes(dq)));
    },
    async patientGet(pid) {
      await gate();
      const p = myPatient(pid); audit('view', pid);
      const o = S.owners.find((x) => x.id === p.owner_id) || null;
      const visits = S.visits.filter((v) => v.patient_id === pid && !v.deleted_at).map((v) => {
        const d = curVersion(v).data;
        const sent = S.posts.filter((x) => x.visit_id === v.id).slice(-1)[0];
        return Object.assign({ visit_id: v.id, version: v.current_version }, clone(d), {
          sent: sent ? { kind: sent.kind, sent_at: sent.sent_at, version: sent.body.version || null } : null,
          versions: S.versions.filter((x) => x.visit_id === v.id).length });
      }).sort((a, b) => (a.date < b.date ? 1 : -1));
      return { patient: { id: p.id, name: p.name, species: p.species, breed: p.breed, birthday: p.birthday, sex: p.sex, linked_at: p.linked_at, imported: clone(p.imported) },
        owner: o && { id: o.id, name: o.name, phone: o.phone, email: o.email }, visits: visits };
    },
    async patientUpsert(p) {
      await gate();
      const c = clinic();
      const pname = String((p.pet || {}).name || '').trim(), oname = String((p.owner || {}).name || '').trim();
      if (!pname) throw new Error('pet name required');
      if (!oname) throw new Error('owner name required');
      const ph = digits((p.owner || {}).phone);
      let pt = p.patient_id ? myPatient(p.patient_id) : null;
      let o = pt ? S.owners.find((x) => x.id === pt.owner_id) : null;
      if (o) {
        const other = ph && S.owners.find((x) => x.clinic === c && x.phone === ph && x.id !== o.id);
        if (other) o = other; /* 本物と同じ：同じ電話の飼い主にまとめる（電話は一意） */
        else Object.assign(o, { name: oname, phone: ph, email: (p.owner || {}).email || null });
      }
      if (!o && ph) o = S.owners.find((x) => x.clinic === c && x.phone === ph);
      if (!o) { o = { id: uuid(), clinic: c, name: oname, phone: ph, email: (p.owner || {}).email || null }; S.owners.push(o); }
      const pet = p.pet || {};
      if (!pt) { pt = { id: uuid(), clinic: c, created_at: new Date().toISOString() }; S.patients.push(pt); }
      if (p.imported && typeof p.imported === 'object') pt.imported = clone(p.imported);
      Object.assign(pt, { owner_id: o.id, name: pname, species: pet.species || null, breed: pet.breed || null, birthday: pet.birthday || null, sex: pet.sex || null });
      audit('patient_save', pt.id);
      return pt.id;
    },
    async linkKey(pid, keyHash, summary) {
      await gate();
      if (!/^[0-9a-f]{64}$/.test(keyHash || '')) throw new Error('bad key');
      const p = myPatient(pid);
      S.patients.filter((x) => x.clinic === clinic() && x.post_key_hash === keyHash && x.id !== pid).forEach((x) => { x.post_key_hash = null; x.linked_at = null; });
      Object.assign(p, { post_key_hash: keyHash, linked_at: new Date().toISOString(), imported: clone(summary || {}), owner_research_consent_at: summary && summary.rs === true ? new Date().toISOString() : null });
      audit('link', pid);
    },
    async findByKey(keyHash) {
      await gate();
      const p = S.patients.find((x) => x.clinic === clinic() && x.post_key_hash === keyHash && !x.deleted_at);
      return p ? p.id : null;
    },
    async visitSave(v) {
      await gate();
      myPatient(v.patient_id);
      const d = checkVisit(v);
      let vi;
      if (v.visit_id) {
        vi = S.visits.find((x) => x.id === v.visit_id && x.clinic === clinic() && x.patient_id === v.patient_id && !x.deleted_at);
        if (!vi) throw new Error('visit not found');
        vi.current_version++;
      } else { vi = { id: uuid(), clinic: clinic(), patient_id: v.patient_id, current_version: 1, created_at: new Date().toISOString() }; S.visits.push(vi); }
      S.versions.push({ visit_id: vi.id, version: vi.current_version, data: d, edited_by: me.email, edited_at: new Date().toISOString() });
      audit('visit_save', vi.id);
      return { visit_id: vi.id, version: vi.current_version };
    },
    async visitVersions(id) {
      await gate();
      const vi = S.visits.find((x) => x.id === id && x.clinic === clinic());
      if (!vi) throw new Error('visit not found');
      audit('view_versions', id);
      return S.versions.filter((x) => x.visit_id === id).sort((a, b) => b.version - a.version)
        .map((x) => ({ version: x.version, edited_at: x.edited_at, edited_by: x.edited_by, data: clone(x.data) }));
    },
    async visitDelete(id) {
      await gate();
      const vi = S.visits.find((x) => x.id === id && x.clinic === clinic() && !x.deleted_at);
      if (!vi) throw new Error('visit not found');
      vi.deleted_at = new Date().toISOString(); audit('delete', id);
    },
    async letterSend(id) {
      await gate();
      const k = S.clinics[clinic()];
      if (!k.verified) throw new Error('clinic not verified');
      const vi = S.visits.find((x) => x.id === id && x.clinic === clinic() && !x.deleted_at);
      if (!vi) throw new Error('visit not found');
      const p = S.patients.find((x) => x.id === vi.patient_id);
      if (!p.post_key_hash) throw new Error('not linked');
      const d = curVersion(vi).data;
      const last = S.posts.filter((x) => x.visit_id === id && x.kind !== 'withdraw').slice(-1)[0];
      let kind = 'letter';
      if (last) { if (last.body.version === vi.current_version) throw new Error('nothing changed'); kind = 'correction'; }
      const body = { visit_ref: id, version: vi.current_version, clinic_name: k.name, date: d.date, symptom: d.symptom, letter: d.letter, meds: clone(d.meds), next_date: d.next_date, next_label: d.next_label };
      const row = { seq: ++S.seq, key_hash: p.post_key_hash, clinic: k.id, visit_id: id, kind: kind, body: body, verified: k.verified, sent_at: new Date().toISOString() };
      S.posts.push(row); audit('send', id);
      return { seq: row.seq, kind: kind };
    },
    async letterWithdraw(id) {
      await gate();
      const k = S.clinics[clinic()];
      const vi = S.visits.find((x) => x.id === id && x.clinic === clinic());
      if (!vi) throw new Error('visit not found');
      const sent = S.posts.filter((x) => x.visit_id === id && x.kind !== 'withdraw');
      if (!sent.length) throw new Error('not sent');
      const p = S.patients.find((x) => x.id === vi.patient_id);
      if (!p.post_key_hash) throw new Error('not linked');
      const row = { seq: ++S.seq, key_hash: p.post_key_hash, clinic: k.id, visit_id: id, kind: 'withdraw', body: { visit_ref: id, clinic_name: k.name }, verified: k.verified, sent_at: new Date().toISOString() };
      S.posts.push(row); audit('withdraw', id);
      return { seq: row.seq, kind: 'withdraw' };
    },
    async importRows(rows) {
      await gate();
      clinic();
      if (!Array.isArray(rows)) throw new Error('bad rows');
      if (rows.length > 1000) throw new Error('too many rows');
      if (rows.some((r) => !String(r.owner_name || '').trim() || !String(r.pet_name || '').trim())) throw new Error('pet name required');
      for (const r of rows) {
        const pid = await api.patientUpsert({ owner: { name: r.owner_name, phone: r.owner_phone }, pet: { name: r.pet_name, species: r.species || null, birthday: r.birthday || null } });
        if (String(r.note || '').trim()) await api.visitSave({ patient_id: pid, date: new Date().toISOString().slice(0, 10), symptom: '取り込み', clinic_note: r.note, letter: '', meds: [] });
      }
      audit('import', String(rows.length));
      return rows.length;
    },
    async inviteStaff(email) {
      await gate();
      clinic();
      if (me.role !== 'director') throw new Error('forbidden');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '')) throw new Error('bad email');
      S.invites.push({ clinic: me.clinic, email: email, role: 'staff' });
      return { ok: true };
    },
    async setPassword(pw) {
      await gate();
      if (!me) throw new Error('not signed in');
      if (String(pw || '').length < 8) throw new Error('weak password');
      S.passwordSet.push(me.email);
    }
  };
  Object.keys(api).forEach((k) => {
    const f = api[k];
    api[k] = async function () { try { return await f.apply(api, arguments); } finally { sessionStorage.setItem('fake.S', JSON.stringify(S)); } };
  });
  window.PAWCARE_CLINIC_API = api;
})();

/* 病院の画面が使う窓口（本番：Supabase）。読み書きはすべてデータベースの関数（RPC）を通す。
 * 関数の中で「どの病院の人か」を確かめ、見た・書いたを記録する（supabase/migrations/0001_clinic.sql）。 */
(function () {
  'use strict';
  function make(cfg) {
    const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: true, storageKey: 'kotopost.clinic.auth' } });
    async function rpc(name, args) {
      const r = await sb.rpc(name, args || {});
      if (r.error) throw new Error(r.error.message || 'error');
      return r.data;
    }
    return {
      async signIn(email, password) {
        const r = await sb.auth.signInWithPassword({ email: email, password: password });
        if (r.error) throw new Error(r.error.message || 'error');
        return { email: r.data.user.email };
      },
      async signOut() { await sb.auth.signOut(); },
      async session() { const r = await sb.auth.getSession(); return r.data && r.data.session ? { email: r.data.session.user.email } : null; },
      me: () => rpc('clinic_me'),
      patients: (q) => rpc('clinic_patients', { q: q || '' }),
      patientGet: (pid) => rpc('clinic_patient_get', { pid: pid }),
      patientUpsert: (p) => rpc('clinic_patient_upsert', { p: p }),
      linkKey: (pid, keyHash, summary) => rpc('clinic_link_key', { pid: pid, key_hash: keyHash, summary: summary }),
      findByKey: (keyHash) => rpc('clinic_find_by_key', { key_hash: keyHash }),
      visitSave: (v) => rpc('clinic_visit_save', { v: v }),
      visitVersions: (id) => rpc('clinic_visit_versions', { visit_id: id }),
      visitDelete: (id) => rpc('clinic_visit_delete', { visit_id: id }),
      letterSend: (id) => rpc('clinic_letter_send', { visit_id: id }),
      letterWithdraw: (id) => rpc('clinic_letter_withdraw', { visit_id: id }),
      importRows: (rows) => rpc('clinic_import', { rows: rows }),
      async inviteStaff(email) {
        const r = await sb.functions.invoke('invite-staff', { body: { email: email, role: 'staff' } });
        if (r.error) throw new Error(r.error.context && r.error.context.status === 403 ? 'forbidden' : (r.error.message || 'error'));
        return r.data;
      },
      async setPassword(pw) {
        const r = await sb.auth.updateUser({ password: pw });
        if (r.error) throw new Error(/weak|short|least/i.test(r.error.message || '') ? 'weak password' : (r.error.message || 'error'));
      }
    };
  }
  window.PAWCARE_CLINIC_API_MAKE = make;
})();

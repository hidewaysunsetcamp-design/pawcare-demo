/* ことぽすと for 病院 の接続先。url が空のあいだは「準備中です」だけを出す。
 * anonKey は公開してよい鍵（Supabase の anon key）。秘密の鍵（service_role）は絶対にここへ置かない。 */
window.KP_CLINIC_CONFIG = window.KP_CLINIC_CONFIG || { url: '', anonKey: '' };

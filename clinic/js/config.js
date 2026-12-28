/* ことぽすと for 病院 の接続先。url が空のあいだは「準備中です」だけを出す。
 * anonKey は公開してよい鍵（Supabase の anon key）。秘密の鍵（service_role）は絶対にここへ置かない。 */
/* letterOnly：true（既定）のあいだは「お手紙」だけ。病院だけのメモとエクセルの取り込みを出さない（ADR-062）。
 * カルテ（診療簿）として使うのは、電子保存の決まりを専門家に確かめてから。 */
window.KP_CLINIC_CONFIG = window.KP_CLINIC_CONFIG || { url: '', anonKey: '', letterOnly: true };

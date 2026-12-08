/* ことぽすと for 病院 とつなぐための設定（v2.3）。
 * clinicLink が false のあいだは、病院とのつながり（ポスト）の機能はすべて隠れる。
 * url・anonKey は Supabase の「公開してよい」値（anon key）。秘密の鍵はここに置かない。 */
window.PAWCARE_CLOUD = window.PAWCARE_CLOUD || { url: '', anonKey: '', clinicLink: false };

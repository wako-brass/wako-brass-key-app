// ============================================================
// 設定ファイル：デプロイ後にここだけ書き換えてください
// ============================================================
// 入れ方は README.md の「3. config.js に値を入れる」を見てください。
//
// ここに入れてよいのは公開前提の値だけです。
// - LIFF ID: 公開前提のIDです
// - Supabase URL: 公開前提のURLです
// - Supabase anon key: 公開前提のキーです（ブラウザから使う想定のキー）
// ここに絶対に書かないもの：
// - LINEのチャネルシークレット / チャネルアクセストークン
// - Supabaseの service_role キー
// ============================================================

window.APP_CONFIG = {
// LINE Developersコンソール > LINEログインチャネル > LIFFタブ で発行されるID
// 例: "2013011481-AbCdEfGh"
liffId: "2013011481-xZP4n4sZ",

// Supabase: プロジェクト画面 > Settings > API の "Project URL"
// 例: "https://xxxxxxxxxxxx.supabase.co"
supabaseUrl: "https://kygddzxthfukdmtjyzgu.supabase.co",

// Supabase: プロジェクト画面 > Settings > API の "anon public" キー
supabaseAnonKey: "sb_publishable_lDoinud5lSpMHS2Zj9liDw_Yl9yc94m",
};

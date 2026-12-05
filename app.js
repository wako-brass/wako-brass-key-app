"use strict";
/* ============================================================
   部室の鍵管理（LIFF版）
   - Supabase設定あり: 全員で同じデータを共有（REST + Realtime）
   - Supabase設定なし: localStorageのデモモード（この端末のみ）
   - LINE内: LIFFプロフィールを報告者に使う / LINE外: 名前選択
   ============================================================ */

const CFG = window.APP_CONFIG || {};
const hasSupabase = Boolean(CFG.supabaseUrl && CFG.supabaseAnonKey);
const sb = hasSupabase ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

const $ = (id) => document.getElementById(id);

/* ---------- 状態 ---------- */
let members = [];      // [{id, name, line_user_id}]
let holders = [];      // [{slot, member_id, since}]
let room = { is_open: false, last_actor_member_id: null, last_action: null, updated_at: null };
let events = [];       // 新しい順
let lineProfile = null; // {userId, displayName, pictureUrl}
let currentMemberId = null;

const memberName = (id) => {
  const m = members.find((x) => x.id === id);
  return m ? m.name : "（不明）";
};
const fmtDateTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const daysHeld = (since) => {
  if (!since) return 0;
  const ms = Date.now() - new Date(since).getTime();
  return Math.max(0, Math.floor(ms / 86400000));
};
const nowIso = () => new Date().toISOString();
const uid = () => "local-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

/* ============================================================
   データ層（Supabase / デモ共通インターフェース）
   ============================================================ */
const LS_KEY = "keyapp-demo-v1";

function demoSeed() {
  const t = nowIso();
  return {
    members: [
      { id: "demo-tanaka", name: "たなか", line_user_id: null },
      { id: "demo-sato", name: "さとう", line_user_id: null },
      { id: "demo-suzuki", name: "すずき", line_user_id: null },
    ],
    holders: [
      { slot: 1, member_id: "demo-tanaka", since: t },
      { slot: 2, member_id: "demo-sato", since: t },
      { slot: 3, member_id: "demo-suzuki", since: t },
    ],
    room: { is_open: false, last_actor_member_id: null, last_action: null, updated_at: null },
    events: [],
  };
}
function demoLoad() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* ignore */ }
  const seed = demoSeed();
  localStorage.setItem(LS_KEY, JSON.stringify(seed));
  return seed;
}
function demoSave(data) {
  localStorage.setItem(LS_KEY, JSON.stringify(data));
}

async function loadAll() {
  if (sb) {
    const [m, h, r, e] = await Promise.all([
      sb.from("members").select("*").order("created_at", { ascending: true }),
      sb.from("holders").select("*").order("slot", { ascending: true }),
      sb.from("room_state").select("*").eq("id", 1).single(),
      sb.from("events").select("*").order("created_at", { ascending: false }).limit(100),
    ]);
    if (m.error) throw m.error;
    if (h.error) throw h.error;
    if (r.error) throw r.error;
    if (e.error) throw e.error;
    members = m.data; holders = h.data; room = r.data; events = e.data;
  } else {
    const d = demoLoad();
    members = d.members; holders = d.holders; room = d.room; events = d.events;
  }
  resolveCurrentMember();
  render();
}

/* 操作は「イベント追加」と「状態更新」をセットで行う */
async function applyChange({ event, roomPatch, holderPatch }) {
  if (sb) {
    if (event) {
      const { error } = await sb.from("events").insert(event);
      if (error) throw error;
    }
    if (roomPatch) {
      const { error } = await sb.from("room_state").update(roomPatch).eq("id", 1);
      if (error) throw error;
    }
    if (holderPatch) {
      const { error } = await sb.from("holders")
        .update({ member_id: holderPatch.member_id, since: holderPatch.since })
        .eq("slot", holderPatch.slot);
      if (error) throw error;
    }
    await loadAll();
  } else {
    const d = demoLoad();
    if (event) d.events.unshift({ id: uid(), created_at: nowIso(), ...event });
    if (roomPatch) d.room = { ...d.room, ...roomPatch };
    if (holderPatch) {
      const h = d.holders.find((x) => x.slot === holderPatch.slot);
      if (h) { h.member_id = holderPatch.member_id; h.since = holderPatch.since; }
    }
    demoSave(d);
    await loadAll();
  }
}

async function addMember(name, lineUserId) {
  if (sb) {
    const { data, error } = await sb.from("members")
      .insert({ name, line_user_id: lineUserId || null })
      .select().single();
    if (error) throw error;
    return data;
  }
  const d = demoLoad();
  const m = { id: uid(), name, line_user_id: lineUserId || null };
  d.members.push(m);
  demoSave(d);
  return m;
}

async function renameMember(id, name) {
  if (sb) {
    const { error } = await sb.from("members").update({ name }).eq("id", id);
    if (error) throw error;
  } else {
    const d = demoLoad();
    const m = d.members.find((x) => x.id === id);
    if (m) m.name = name;
    demoSave(d);
  }
  await loadAll();
}

async function linkLineUser(memberId, lineUserId) {
  if (sb) {
    await sb.from("members").update({ line_user_id: lineUserId }).eq("id", memberId);
  } else {
    const d = demoLoad();
    const m = d.members.find((x) => x.id === memberId);
    if (m) m.line_user_id = lineUserId;
    demoSave(d);
  }
}

/* ============================================================
報告者の決定（LINEプロフィール優先、なければ名前選択）
============================================================ */
function resolveCurrentMember() {
if (lineProfile) {
let m = members.find((x) => x.line_user_id && x.line_user_id === lineProfile.userId);
if (m) { currentMemberId = m.id; return;}
// LINE表示名と同名のメンバーがいれば、その人として扱う（初回のみ紐づけ）
m = members.find((x) => x.name === lineProfile.displayName);
if (m) {
currentMemberId = m.id;
linkLineUser(m.id, lineProfile.userId).catch(() => {});
return;
}
currentMemberId = null; // 未登録：下の「メンバーに追加」で自動登録する
return;
}
const sel = $("memberSelect");
currentMemberId = sel && sel.value? sel.value: (members[0]? members[0].id: null);
}

async function ensureLineMember() {
// LINEで開いていて、まだメンバーにいない人は表示名で自動登録する
if (!lineProfile || currentMemberId) return;
const created = await addMember(lineProfile.displayName, lineProfile.userId);
await loadAll();
currentMemberId = created.id;
render();
}

/* ============================================================
描画
============================================================ */
function render() {
/* 部室バナー */
const banner = $("roomBanner");
banner.className = "room-banner " + (room.is_open? "is-open": "is-closed");
$("roomStatus").textContent = room.is_open? "🔓 開いています": "🔒 閉まっています";
if (room.updated_at && room.last_actor_member_id) {
const verb = room.last_action === "open"? "開けた": "閉めた";
$("roomDetail").textContent =
`最後に${verb}人：${memberName(room.last_actor_member_id)}（${fmtDateTime(room.updated_at)}）`;
} else {
$("roomDetail").textContent = "まだ開閉の報告がありません";
}

/* 報告者 */
if (lineProfile) {
$("lineUser").hidden = false;
$("memberSelectWrap").hidden = true;
$("lineUserName").textContent = lineProfile.displayName;
const icon = $("lineUserIcon");
if (lineProfile.pictureUrl) { icon.src = lineProfile.pictureUrl; icon.hidden = false;}
} else {
$("lineUser").hidden = true;
$("memberSelectWrap").hidden = false;
const sel = $("memberSelect");
const prev = sel.value;
sel.innerHTML = members.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join("");
if (members.some((m) => m.id === prev)) sel.value = prev;
if (currentMemberId && members.some((m) => m.id === currentMemberId)) sel.value = currentMemberId;
}

/* 鍵持ち */
const grid = $("holderGrid");
grid.innerHTML = "";
[...holders].sort((a, b) => a.slot - b.slot).forEach((h) => {
const card = document.createElement("div");
card.className = "holder-card";
const days = daysHeld(h.since);
const others = members.filter((m) => m.id!== h.member_id);
card.innerHTML = `
<div class="holder-key">鍵 ${h.slot}</div>
<div class="holder-name">${escapeHtml(memberName(h.member_id))}</div>
<div class="holder-since">${fmtDate(h.since)} から ・ ${days === 0? "今日から": days + "日経過"}</div>
<select aria-label="渡す相手">
${others.map((m) => `<option value="${m.id}">${escapeHtml(m.name)} に渡す</option>`).join("")}
</select>
<button class="btn btn-handover" type="button">鍵を渡した</button>`;
card.querySelector(".btn-handover").addEventListener("click", async () => {
const toId = card.querySelector("select").value;
if (!toId) { alert("渡す相手がいません。先にメンバーを追加してください。"); return;}
await doHandover(h.slot, h.member_id, toId);
});
grid.appendChild(card);
});

/* 履歴 */
const list = $("eventList");
list.innerHTML = "";
$("eventEmpty").hidden = events.length > 0;
events.forEach((ev) => {
const li = document.createElement("li");
li.innerHTML = `<span class="event-time">${fmtDateTime(ev.created_at)}</span>${escapeHtml(eventText(ev))}`;
list.appendChild(li);
});

/* メンバー管理 */
const ml = $("memberList");
ml.innerHTML = "";
members.forEach((m) => {
const li = document.createElement("li");
li.innerHTML = `<input type="text" value="${escapeHtml(m.name)}" maxlength="30"><button class="btn btn-small" type="button">名前を変更</button>`;
li.querySelector("button").addEventListener("click", async () => {
const name = li.querySelector("input").value.trim();
if (!name || name === m.name) return;
await renameMember(m.id, name);
});
ml.appendChild(li);
});
}

function eventText(ev) {
switch (ev.type) {
case "open": return `${memberName(ev.actor_member_id)} さんが部室を開けました`;
case "close": return `${memberName(ev.actor_member_id)} さんが部室を閉めました`;
case "handover":
return `鍵${ev.holder_slot}：${memberName(ev.from_member_id)} → ${memberName(ev.to_member_id)} に渡しました`;
default: return ev.note || ev.type;
}
}

function escapeHtml(s) {
return String(s?? "").replace(/[&<>"']/g, (c) => ({
"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
}

/* ============================================================
操作
============================================================ */
async function requireActor() {
await ensureLineMember();
if (!currentMemberId) {
alert("先にあなたの名前を選んでください（メンバーにいない場合は下のメンバー管理から追加してください）。");
return null;
}
return currentMemberId;
}

async function doOpenClose(type) {
const actor = await requireActor();
if (!actor) return;
const isOpen = type === "open";
if (room.is_open === isOpen) {
if (!confirm(isOpen? "すでに「開いています」になっています。それでも報告しますか？": "すでに「閉まっています」になっています。それでも報告しますか？")) return;
}
await applyChange({
event: { type, actor_member_id: actor},
roomPatch: { is_open: isOpen, last_actor_member_id: actor, last_action: type, updated_at: nowIso()},
});
}

async function doHandover(slot, fromId, toId) {
await applyChange({
event: { type: "handover", actor_member_id: fromId, from_member_id: fromId, to_member_id: toId, holder_slot: slot},
holderPatch: { slot, member_id: toId, since: nowIso()},
});
}

function shareText() {
const holderText = [...holders].sort((a, b) => a.slot - b.slot)
.map((h) => `鍵${h.slot}：${memberName(h.member_id)}`).join(" / ");
return `\n部室は今 ${room.is_open? "開いています": "閉まっています"}\n鍵持ち：${holderText}`;
}

/* ============================================================
初期化
============================================================ */
async function initLiff() {
if (!CFG.liffId) {
$("liffNotice").hidden = false;
$("liffNotice").textContent = "LIFF未設定のため、ブラウザモードで動作中です（名前を選んで使えます）";
return;
}
try {
await liff.init({ liffId: CFG.liffId});
if (liff.isInClient() || liff.isLoggedIn()) {
if (!liff.isLoggedIn()) { liff.login(); return;}
lineProfile = await liff.getProfile();
}
} catch (e) {
console.warn("LIFF初期化に失敗しました。名前選択モードで続けます。", e);
}
}

async function init() {
if (!hasSupabase) $("demoNotice").hidden = false;

$("openBtn").addEventListener("click", () => doOpenClose("open").catch(alertError));
$("closeBtn").addEventListener("click", () => doOpenClose("close").catch(alertError));
$("memberSelect").addEventListener("change", (e) => { currentMemberId = e.target.value;});
$("addMemberForm").addEventListener("submit", async (e) => {
e.preventDefault();
const name = $("newMemberName").value.trim();
if (!name) return;
if (members.some((m) => m.name === name)) { alert("同じ名前のメンバーがすでにいます。"); return;}
await addMember(name, null).catch(alertError);
$("newMemberName").value = "";
await loadAll();
});
$("shareBtn").addEventListener("click", async () => {
const text = shareText();
try {
if (window.liff && CFG.liffId && liff.isInClient() && liff.isApiAvailable("shareTargetPicker")) {
await liff.shareTargetPicker([{ type: "text", text}]);
return;
}
throw new Error("not-in-line");
} catch (e) {
try {
await navigator.clipboard.writeText(text);
alert("今の状態をコピーしました。LINEグループに貼り付けてください。");
} catch (_) {
alert(text);
}
}
});

await initLiff();
await loadAll();
await ensureLineMember().catch(() => {});
await loadAll();

// Supabase Realtime：他の人の更新を自動で反映する
if (sb) {
sb.channel("keyapp-changes")
.on("postgres_changes", { event: "*", schema: "public", table: "events"}, () => loadAll().catch(() => {}))
.on("postgres_changes", { event: "*", schema: "public", table: "holders"}, () => loadAll().catch(() => {}))
.on("postgres_changes", { event: "*", schema: "public", table: "room_state"}, () => loadAll().catch(() => {}))
.on("postgres_changes", { event: "*", schema: "public", table: "members"}, () => loadAll().catch(() => {}))
.subscribe();
}
}

function alertError(e) {
console.error(e);
alert("うまく保存できませんでした。通信状態を確認してもう一度試してください。");
}

document.addEventListener("DOMContentLoaded", () => {
init().catch((e) => {
console.error(e);
$("roomStatus").textContent = "読み込みに失敗しました";
$("roomDetail").textContent = "ページを再読み込みしてみてください";
});
});

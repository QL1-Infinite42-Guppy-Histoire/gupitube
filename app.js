"use strict";
const CFG = window.GUPPYTUBE_CONFIG;
const $ = (id) => document.getElementById(id);
const ZERO = "0x0000000000000000000000000000000000000000";

const TOKEN_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
];
const REGISTRY_ABI = [
  "function videoCount() view returns (uint256)",
  "function getVideos(uint256,uint256) view returns (tuple(address creator,string title,string contentURI,string thumbnailURI,uint32 durationSec,uint64 createdAt,bool hidden)[] page, uint256[] ids)",
  "function getVideo(uint256) view returns (tuple(address creator,string title,string contentURI,string thumbnailURI,uint32 durationSec,uint64 createdAt,bool hidden))",
  "function registerVideo(string,string,string,uint32) returns (uint256)",
  "function setChannel(string,string)",
  "function channels(address) view returns (string,string)",
  "function creatorVideoIds(address) view returns (uint256[])",
  "function setHidden(uint256,bool)",
];
const POOL_ABI = [
  "function previewBudget() view returns (uint256)",
  "function currentEpoch() view returns (uint256)",
  "function epochClaimed(uint256) view returns (uint256)",
  "function claim(address,uint256,uint256,uint256,bytes)",
];
const GUPINAME_ABI = [
  "function isAvailable(string) view returns (bool)",
  "function priceForLength(uint256) view returns (uint256)",
  "function claim(string)",
  "function hasName(address) view returns (bool)",
  "function primaryName(address) view returns (string)",
  "function tokenIdOf(string) pure returns (uint256)",
  "function tokenURI(uint256) view returns (string)",
  "function deposit(string,uint256)",
  "function withdraw(string,uint256)",
  "function depositOf(string) view returns (uint256)",
  "function setPrimary(string)",
  "function ownerOf(uint256) view returns (address)",
  "function approve(address,uint256)",
];
const MONETIZATION_ABI = [
  "function noRevenue(uint256) view returns (bool)",
  "function setNoRevenue(uint256,bool)",
];
async function fetchNoRevenue(videoId) {
  if (!CFG.contracts.monetization || videoId === undefined) return false;
  try {
    const m = new ethers.Contract(CFG.contracts.monetization, MONETIZATION_ABI, readProvider);
    return await m.noRevenue(BigInt(videoId));
  } catch { return false; }
}
const VIDEONAME_ABI = [
  "function link(uint256,uint256)",
  "function videoName(uint256) view returns (uint256)",
  "function videosOfName(uint256) view returns (uint256[])",
  "function channelOwner(uint256) view returns (address)",
];
async function linkVideoToPrimary(videoId) {
  if (!CFG.contracts.videoName) return false;
  const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
  const primary = await gn.primaryName(account);
  if (!primary) return false;
  const tokenId = await gn.tokenIdOf(primary);
  const vn = new ethers.Contract(CFG.contracts.videoName, VIDEONAME_ABI, signer);
  await (await vn.link(BigInt(videoId), tokenId)).wait();
  return true;
}
const SUBS_ABI = [
  "function priceOf(address) view returns (uint256)",
  "function setPrice(uint256)",
  "function subscribe(address,uint256)",
  "function isSubscribed(address,address) view returns (bool)",
  "function expiryOf(address,address) view returns (uint256)",
];

const SAMPLE_VIDEOS = [
  { id: "sample1", title: "（サンプル）GupiTubeへようこそ", creator: ZERO, contentURI: "", thumbnailURI: "", durationSec: 0, createdAt: 0, hidden: false, sample: true },
  { id: "sample2", title: "（サンプル）トークン発行後に実データへ切り替わります", creator: ZERO, contentURI: "", thumbnailURI: "", durationSec: 0, createdAt: 0, hidden: false, sample: true },
];

let provider = null;       // ethers BrowserProvider (wallet)
let signer = null;
let account = null;
let readProvider = new ethers.JsonRpcProvider(CFG.rpcUrl);
let videos = [];
let currentVideo = null;
let watchSeconds = 0;
let watchSessionId = null;
let heartbeatTimer = null;
let watchTimer = null;

const live = {
  token: () => !!CFG.contracts.token,
  registry: () => !!CFG.contracts.registry,
  pool: () => !!CFG.contracts.rewardPool,
  subs: () => !!CFG.contracts.subscriptions,
  gupiName: () => !!CFG.contracts.gupiName,
};

function resolveURI(uri) {
  // On-chain URIs are attacker-controlled: only allow ipfs:// and https://.
  if (!uri || typeof uri !== "string") return "";
  if (uri.startsWith("ipfs://")) return CFG.ipfsGateway + uri.slice(7);
  if (uri.startsWith("https://")) return uri;
  return "";
}
function shortAddr(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
function fmtGuppy(wei) {
  const n = Number(ethers.formatEther(wei));
  return n.toLocaleString("ja-JP", { maximumFractionDigits: 4 }) + " " + (CFG.tokenSymbol || "GUPI");
}
function banner(msg) {
  const b = $("status-banner");
  if (!msg) { b.hidden = true; return; }
  b.hidden = false; b.textContent = msg;
}
function showView(name) {
  for (const v of ["home", "watch", "upload", "channel", "name", "market", "token"]) {
    $("view-" + v).hidden = v !== name;
  }
  if (name !== "watch") stopWatchTimer();
  if (name === "name") loadOwnedNames().catch(() => {});
  if (name === "market") loadMarket().catch(() => {});
  window.scrollTo(0, 0);
}
document.querySelectorAll("[data-nav]").forEach((el) =>
  el.addEventListener("click", (e) => { e.preventDefault(); showView(el.dataset.nav); })
);

// ---------- wallet ----------
async function ensureChain() {
  const hex = "0x" + CFG.chainId.toString(16);
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if (e.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [{
          chainId: hex, chainName: CFG.chainName,
          nativeCurrency: { name: CFG.nativeSymbol, symbol: CFG.nativeSymbol, decimals: 18 },
          rpcUrls: [CFG.rpcUrl], blockExplorerUrls: [CFG.explorerUrl],
        }],
      });
    } else throw e;
  }
}
function paintConnected() {
  $("switch-account").hidden = !account;
  const btn = $("connect");
  btn.textContent = "● " + shortAddr(account);
  btn.classList.add("connected");
}
let connecting = false;
async function connect() {
  connecting = true;
  try {
  if (!window.ethereum) { alert("MetaMaskなどのウォレットが見つかりません"); return; }
  // Account permission first: switching chains before the site is
  // connected can hang or fail silently in mobile MetaMask.
  const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
  if (!accounts || !accounts.length) throw new Error("アカウントが選択されませんでした");
  account = accounts[0];
  await ensureChain();
  // Signature is required to connect: proves this wallet is yours.
  const loginMsg = "GupiTube login\n" + account + "\n" + Math.floor(Date.now() / 1000);
  const signature = await window.ethereum.request({
    method: "personal_sign", params: [loginMsg, account],
  });
  if (ethers.verifyMessage(loginMsg, signature).toLowerCase() !== account.toLowerCase()) {
    account = null;
    throw new Error("署名の確認に失敗しました");
  }
  paintConnected();
  localStorage.setItem("gupitube-session", JSON.stringify({ account, signedAt: Date.now() }));
  provider = new ethers.BrowserProvider(window.ethereum);
  signer = await provider.getSigner();
  account = await signer.getAddress();
  paintConnected();
  showToast("接続しました ● " + shortAddr(account));
  await refreshBalance();
  await loadChannel();
  await loadGupiName();
  } finally { connecting = false; }
}
function disconnect() {
  localStorage.removeItem("gupitube-session");
  account = null; signer = null; provider = null;
  nameCache = { account: null, has: false };
  const btn = $("connect");
  btn.textContent = "ウォレット接続";
  btn.classList.remove("connected");
  $("guppy-balance").hidden = true;
  $("disconnect-modal").hidden = true;
}
$("connect").addEventListener("click", () => {
  if (account) {
    $("disconnect-addr").textContent = shortAddr(account) + " の接続をこのサイトから解除します。";
    $("disconnect-modal").hidden = false;
    return;
  }
  connect().catch((e) => alert(e.message));
});
$("disconnect-cancel").addEventListener("click", () => { $("disconnect-modal").hidden = true; });
$("disconnect-confirm").addEventListener("click", disconnect);
$("disconnect-modal").addEventListener("click", (e) => {
  if (e.target === $("disconnect-modal")) $("disconnect-modal").hidden = true;
});
if (window.ethereum) {
  window.ethereum.on("accountsChanged", () => { if (account && !connecting) location.reload(); });
  window.ethereum.on("chainChanged", () => { if (account && !connecting) location.reload(); });
  // Keep the connection across visits: restore only if this wallet
  // signed before and is still authorized in MetaMask.
  (async () => {
    try {
      const saved = JSON.parse(localStorage.getItem("gupitube-session") || "null");
      if (!saved || !saved.account) return;
      const accounts = await window.ethereum.request({ method: "eth_accounts" });
      if (!accounts.map((a) => a.toLowerCase()).includes(saved.account.toLowerCase())) return;
      account = saved.account;
      paintConnected();
      provider = new ethers.BrowserProvider(window.ethereum);
      signer = await provider.getSigner();
      refreshBalance().catch(() => {});
      loadChannel().catch(() => {});
      loadGupiName().catch(() => {});
    } catch {}
  })();
}
async function refreshBalance() {
  const el = $("guppy-balance");
  if (!account || !live.token()) { el.hidden = true; return; }
  const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, readProvider);
  el.textContent = fmtGuppy(await token.balanceOf(account));
  el.hidden = false;
}
async function ensureWriteChain() {
  // Guard against the user switching networks after connecting.
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CFG.chainId) await ensureChain();
}
function requireWallet() {
  if (!signer) { alert("先にウォレットを接続してください"); return false; }
  return true;
}
function requireToken() {
  if (!live.token()) { alert("トークンはまだ発行されていません"); return false; }
  return true;
}
// GupiName is the participation pass: posting and every GUPI action
// require holding a name. Viewing stays open to everyone.
let nameCache = { account: null, has: false };
async function requireName() {
  if (!live.gupiName()) { alert("GupiNameがまだデプロイされていません"); return false; }
  if (nameCache.account === account && nameCache.has) return true;
  try {
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const has = await gn.hasName(account);
    nameCache = { account, has };
    if (!has) {
      alert("この操作にはGupiNameが必要です。チャンネル画面で名前を取得してください");
      showView("name");
      return false;
    }
    return true;
  } catch (e) { alert(e.shortMessage || e.message); return false; }
}

// ---------- home / video list ----------
// Local trial posts (IndexedDB): lets creators test the upload flow
// before the registry is deployed. Stored only on this device.
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("gupitube", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("localVideos", { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function saveLocalVideo(record) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("localVideos", "readwrite");
    tx.objectStore("localVideos").add(record);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
async function loadLocalVideos() {
  try {
    const db = await idb();
    const rows = await new Promise((resolve, reject) => {
      const req = db.transaction("localVideos").objectStore("localVideos").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return rows.reverse().map((r) => ({
      id: "local-" + r.id, creator: account || "", title: r.title,
      contentURI: URL.createObjectURL(r.file),
      thumbnailURI: r.thumb ? URL.createObjectURL(r.thumb) : "",
      durationSec: r.durationSec, local: true,
    }));
  } catch { return []; }
}

async function loadVideos() {
  if (!live.registry()) {
    const local = await loadLocalVideos();
    videos = [...local, ...SAMPLE_VIDEOS];
    $("home-note").textContent = "レジストリ未デプロイのため、お試し投稿（この端末）とサンプル表示です。";
  } else {
    const registry = new ethers.Contract(CFG.contracts.registry, REGISTRY_ABI, readProvider);
    const [page, ids] = await registry.getVideos(0, 24);
    videos = page.map((v, i) => ({
      id: ids[i].toString(), title: v.title, creator: v.creator,
      contentURI: v.contentURI, thumbnailURI: v.thumbnailURI,
      durationSec: Number(v.durationSec), createdAt: Number(v.createdAt), hidden: v.hidden,
    })).filter((v) => !v.hidden);
    $("home-note").textContent = videos.length ? "" : "まだ動画がありません。最初の投稿をどうぞ。";
  }
  renderGrid($("video-grid"), videos);
}
function renderGrid(el, list, opts = {}) {
  const q = ($("search").value || "").toLowerCase();
  el.innerHTML = "";
  for (const v of list) {
    if (q && !v.title.toLowerCase().includes(q)) continue;
    const card = document.createElement("div");
    card.className = "card";
    const thumbDiv = document.createElement("div");
    thumbDiv.className = "thumb";
    const thumbUrl = resolveURI(v.thumbnailURI);
    if (thumbUrl) {
      const img = document.createElement("img");
      img.src = thumbUrl; img.alt = ""; img.loading = "lazy"; img.decoding = "async";
      img.onerror = () => { img.remove(); thumbDiv.textContent = "🐟"; };
      thumbDiv.appendChild(img);
    } else {
      thumbDiv.textContent = "🐟";
    }
    const body = document.createElement("div");
    body.className = "body";
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = v.title;
    const meta = document.createElement("div");
    meta.className = "note";
    meta.textContent = v.sample ? "サンプル" : v.local ? "お試し（この端末）" : shortAddr(v.creator);
    body.append(title, meta);
    if (opts.deletable && !v.sample && !v.local) {
      const del = document.createElement("button");
      del.className = "delete-btn";
      del.textContent = v.hidden ? "非表示中（再表示）" : "投稿を削除";
      del.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!v.hidden && !confirm(`「${v.title}」を削除しますか？一覧から消えます。`)) return;
        try {
          await ensureWriteChain();
          const registry = new ethers.Contract(CFG.contracts.registry, REGISTRY_ABI, signer);
          await (await registry.setHidden(BigInt(v.id), !v.hidden)).wait();
          showToast(v.hidden ? "再表示しました" : "削除しました");
          await loadChannel(); await loadVideos();
        } catch (err) { alert(err.shortMessage || err.message); }
      });
      body.appendChild(del);
      if (CFG.contracts.videoName) {
        const linkBtn = document.createElement("button");
        linkBtn.className = "delete-btn";
        linkBtn.textContent = "GupiNameへ紐付け確認中…";
        (async () => {
          const vn = new ethers.Contract(CFG.contracts.videoName, VIDEONAME_ABI, readProvider);
          const linked = await vn.videoName(BigInt(v.id));
          linkBtn.textContent = linked === 0n ? "この動画をGupiNameへ紐付ける" : "GupiNameへ紐付け済み";
          linkBtn.disabled = linked !== 0n;
        })().catch(() => { linkBtn.textContent = "紐付け状態の取得に失敗"; });
        linkBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          try {
            await ensureWriteChain();
            const ok = await linkVideoToPrimary(BigInt(v.id));
            showToast(ok ? "紐付けました" : "先にtestGupiNameを取得してください");
            await loadChannel();
          } catch (err) { alert(err.shortMessage || err.message); }
        });
        body.appendChild(linkBtn);
      }
      if (CFG.contracts.monetization) {
        const rev = document.createElement("button");
        rev.className = "delete-btn";
        rev.textContent = "収益設定を確認中…";
        fetchNoRevenue(v.id).then((flag) => {
          v.noRevenue = flag;
          rev.textContent = flag ? "収益を受け取らない設定中（解除）" : "収益を受け取らない設定にする";
        });
        rev.addEventListener("click", async (e) => {
          e.stopPropagation();
          try {
            await ensureWriteChain();
            const m = new ethers.Contract(CFG.contracts.monetization, MONETIZATION_ABI, signer);
            await (await m.setNoRevenue(BigInt(v.id), !v.noRevenue)).wait();
            showToast(v.noRevenue ? "収益設定を解除しました" : "収益を受け取らない設定にしました");
            await loadChannel();
          } catch (err) { alert(err.shortMessage || err.message); }
        });
        body.appendChild(rev);
      }
    }
    card.append(thumbDiv, body);
    card.addEventListener("click", () => openWatch(v));
    el.appendChild(card);
  }
}
$("search").addEventListener("input", () => renderGrid($("video-grid"), videos));
$("reload").addEventListener("click", () => loadVideos().catch((e) => banner(e.message)));

// ---------- watch ----------
function openWatch(v) {
  currentVideo = v;
  watchSeconds = 0;
  watchSessionId = null;
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  $("watch-title").textContent = v.title;
  $("watch-creator").textContent = v.sample ? "サンプル動画" : "クリエイター: " + shortAddr(v.creator);
  $("watch-date").textContent = v.createdAt ? new Date(v.createdAt * 1000).toLocaleString("ja-JP") : "";
  const player = $("player");
  player.preload = "metadata";
  player.src = v.contentURI ? resolveURI(v.contentURI) : "";
  player.load();
  // Censorship/failure resistance: on playback error, rotate IPFS gateways.
  let gatewayIdx = 0;
  player.onerror = () => {
    if (!v.contentURI || !v.contentURI.startsWith("ipfs://")) return;
    const gateways = CFG.ipfsGateways || [CFG.ipfsGateway];
    gatewayIdx += 1;
    if (gatewayIdx < gateways.length) {
      player.src = gateways[gatewayIdx] + v.contentURI.slice(7);
      player.play().catch(() => {});
    }
  };
  updateRewardChip();
  updateWatchButtons();
  fetchNoRevenue(v.id).then((flag) => { v.noRevenue = flag; if (currentVideo === v) updateWatchButtons(); });
  showView("watch");
  player.onplay = startWatchTimer;
  player.onpause = stopWatchTimer;
  player.onended = stopWatchTimer;
}
async function startWatchSession() {
  if (!account || !signer || !CFG.rewardSignerUrl || !currentVideo || currentVideo.sample) return;
  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const authSignature = await signer.signMessage(
      `GupiTube watch session\n${account}\n${currentVideo.id}\n${timestamp}`);
    const res = await fetch(CFG.rewardSignerUrl.replace(/\/$/, "") + "/session", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ account, videoId: currentVideo.id, timestamp, authSignature }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "session error");
    watchSessionId = data.sessionId;
    const beat = async () => {
      try {
        const r = await fetch(CFG.rewardSignerUrl.replace(/\/$/, "") + "/heartbeat", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId: watchSessionId, position: $("player").currentTime }),
        });
        const d = await r.json();
        if (r.ok) { watchSeconds = d.credited; updateRewardChip(); }
      } catch {}
    };
    beat();
    heartbeatTimer = setInterval(beat, 15000);
  } catch (e) { banner("視聴報酬セッションを開始できません: " + (e.shortMessage || e.message)); }
}
function startWatchTimer() {
  if (!watchSessionId && !heartbeatTimer) startWatchSession();
  if (watchTimer) return;
  watchTimer = setInterval(() => { updateRewardChip(); }, 1000);
}
function stopWatchTimer() {
  if (watchTimer) { clearInterval(watchTimer); watchTimer = null; }
}
function updateRewardChip() {
  $("watch-reward").textContent = `視聴報酬: ${watchSeconds} 秒`;
}
function updateWatchButtons() {
  const sample = !currentVideo || currentVideo.sample;
  const noRev = !!(currentVideo && currentVideo.noRevenue);
  $("watch-no-revenue").hidden = !noRev;
  $("tip-btn").disabled = true; // 試験運用中は投げ銭無効
  $("subscribe-btn").disabled = true; // 試験運用中は収益機能すべて無効
  $("claim-btn").disabled = true; // 試験運用中は収益機能すべて無効
  if (noRev) { $("tip-btn").title = "収益を受け取らない設定の動画です"; $("claim-btn").title = "収益を受け取らない設定の動画です"; }
  $("tip-btn").title = "現在、投げ銭は無効です";
  $("claim-btn").title = CFG.rewardSignerUrl ? "" : "報酬署名サービス未設定";
}

$("tip-btn").addEventListener("click", async () => {
  if (!requireWallet() || !requireToken() || !currentVideo || !(await requireName())) return;
  const input = prompt("投げ銭する量（" + (CFG.tokenSymbol || "GUPI") + "）", "10");
  if (!input) return;
  try {
    await ensureWriteChain();
    // チップはチャンネルNFTのデポジット残高へ入る
    if (!CFG.contracts.videoName) { alert("動画-NFT紐付け契約が未デプロイです"); return; }
    const vn = new ethers.Contract(CFG.contracts.videoName, VIDEONAME_ABI, readProvider);
    const tokenId = await vn.videoName(BigInt(currentVideo.id));
    if (tokenId === 0n) { alert("この動画はまだGupiNameへ紐付けられていません"); return; }
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const uri = await gn.tokenURI(tokenId);
    const name = JSON.parse(atob(uri.split(",")[1])).name.replace(/^@/, "");
    const amount = ethers.parseEther(input);
    const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, signer);
    if ((await token.allowance(account, CFG.contracts.gupiName)) < amount) {
      await (await token.approve(CFG.contracts.gupiName, amount)).wait();
    }
    const gnW = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, signer);
    const tx = await gnW.deposit(name, amount);
    banner("投げ銭を送信中… " + tx.hash);
    await tx.wait();
    banner("投げ銭が完了しました。@" + name + " のデポジット残高に入っています。");
    refreshBalance();
  } catch (e) { alert(e.shortMessage || e.message); }
});

$("subscribe-btn").addEventListener("click", async () => {
  if (!requireWallet() || !requireToken() || !currentVideo || !(await requireName())) return;
  try {
    await ensureWriteChain();
    const subs = new ethers.Contract(CFG.contracts.subscriptions, SUBS_ABI, readProvider);
    const price = await subs.priceOf(currentVideo.creator);
    if (price === 0n) { alert("このクリエイターは購読価格を設定していません"); return; }
    const months = Number(prompt(`月額 ${fmtGuppy(price)}。何か月購読しますか（1〜12）`, "1"));
    if (!months || months < 1 || months > 12) return;
    const total = price * BigInt(months);
    const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, signer);
    const allowance = await token.allowance(account, CFG.contracts.subscriptions);
    if (allowance < total) {
      banner("購読の承認を送信中…");
      await (await token.approve(CFG.contracts.subscriptions, total)).wait();
    }
    const subsW = new ethers.Contract(CFG.contracts.subscriptions, SUBS_ABI, signer);
    const tx = await subsW.subscribe(currentVideo.creator, months);
    banner("購読を送信中… " + tx.hash);
    await tx.wait();
    banner("購読が完了しました。");
    refreshBalance();
  } catch (e) { alert(e.shortMessage || e.message); }
});

$("claim-btn").addEventListener("click", async () => {
  if (!requireWallet() || !currentVideo || !(await requireName())) return;
  if (watchSeconds < 10) { alert("もう少し視聴してから受け取ってください（10秒以上）"); return; }
  try {
    await ensureWriteChain();
    if (!watchSessionId) { alert("視聴セッションがありません。再生し直してください"); return; }
    banner("報酬の署名を取得中…");
    const res = await fetch(CFG.rewardSignerUrl.replace(/\/$/, "") + "/voucher", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: watchSessionId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "署名サービスエラー");
    const pool = new ethers.Contract(CFG.contracts.rewardPool, POOL_ABI, signer);
    const tx = await pool.claim(data.account, data.amount, data.epoch, data.nonce, data.signature);
    banner("報酬請求を送信中… " + tx.hash);
    await tx.wait();
    banner(`報酬 ${fmtGuppy(BigInt(data.amount))} を受け取りました。`);
    refreshBalance();
  } catch (e) { alert(e.shortMessage || e.message); banner(""); }
});

$("share-btn").addEventListener("click", async () => {
  if (!currentVideo) return;
  const url = location.origin + location.pathname + "?v=" + currentVideo.id;
  const data = { title: currentVideo.title + " | GupiTube", url };
  try {
    if (navigator.share) { await navigator.share(data); return; }
    throw new Error("no share api");
  } catch (e) {
    if (e.name === "AbortError") return;
    try { await navigator.clipboard.writeText(url); showToast("リンクをコピーしました"); }
    catch { prompt("このリンクをコピーしてください", url); }
  }
});

// ---------- upload ----------
let selectedFile = null;
let selectedDuration = 0;
let thumbnailBlob = null;

async function uploadViaRelay(blob, filename) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = await signer.signMessage(`GupiTube upload\n${account}\n${timestamp}`);
  const res = await fetch(CFG.uploadRelayUrl.replace(/\/$/, "") + "/upload", {
    method: "POST",
    headers: {
      "content-type": blob.type || "application/octet-stream",
      "x-account": account, "x-timestamp": String(timestamp),
      "x-signature": signature, "x-filename": encodeURIComponent(filename),
    },
    body: blob,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "アップロード失敗");
  return data.uri;
}
async function uploadToPinata(file, jwt) {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
    method: "POST", headers: { Authorization: "Bearer " + jwt }, body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.details || "Pinataアップロード失敗");
  return "ipfs://" + data.IpfsHash;
}
async function uploadBlob(blob, filename) {
  if (CFG.uploadRelayUrl) return uploadViaRelay(blob, filename);
  const jwt = $("up-pinata").value.trim();
  if (jwt) {
    localStorage.setItem("pinataJwt", jwt);
    return uploadToPinata(new File([blob], filename, { type: blob.type }), jwt);
  }
  throw new Error("アップロード先が未設定です。URIを直接指定するか、Pinata JWTを入れてください");
}

function onFileSelected(file) {
  if (!file) return;
  selectedFile = file;
  thumbnailBlob = null;
  if (!$("up-title").value.trim()) {
    $("up-title").value = file.name.replace(/\.[^.]+$/, "");
  }
  const url = URL.createObjectURL(file);
  const video = $("up-preview-video");
  video.src = url;
  $("up-preview").hidden = false;
  $("up-file-info").textContent = `${file.name}（${(file.size / 1024 / 1024).toFixed(1)}MB）`;
  video.onloadedmetadata = () => {
    selectedDuration = Math.round(video.duration || 0);
    $("up-file-info").textContent += ` / ${selectedDuration}秒`;
    // Capture a thumbnail frame a little into the video.
    video.currentTime = Math.min(1, (video.duration || 2) / 2);
  };
  video.onseeked = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = Math.round(640 * video.videoHeight / Math.max(1, video.videoWidth));
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => { thumbnailBlob = blob; }, "image/jpeg", 0.8);
    } catch { /* thumbnail is optional */ }
    video.onseeked = null;
  };
}
const dropZone = $("drop-zone");
dropZone.addEventListener("click", () => $("up-file").click());
dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("drag"); });
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag"));
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag");
  onFileSelected(e.dataTransfer.files[0]);
});
$("up-file").addEventListener("change", (e) => onFileSelected(e.target.files[0]));

$("up-submit").addEventListener("click", async () => {
  if (live.registry() && (!requireWallet() || !(await requireName()))) return;
  const status = $("up-status");
  if (!live.registry()) {
    // Pre-issuance trial mode: save on this device so the flow can be tested.
    if (!selectedFile) { alert("動画ファイルを選んでください"); return; }
    await saveLocalVideo({
      title: $("up-title").value.trim() || "無題",
      file: selectedFile, thumb: thumbnailBlob, durationSec: selectedDuration,
    });
    status.textContent = "お試し投稿をこの端末に保存しました（公開はレジストリ発行後）。";
    selectedFile = null;
    await loadVideos();
    showView("home");
    return;
  }
  const btn = $("up-submit");
  btn.disabled = true;
  try {
    await ensureWriteChain();
    let uri = $("up-uri").value.trim();
    let thumb = $("up-thumb").value.trim();
    if (selectedFile) {
      status.textContent = "動画をアップロード中…（大きいファイルは時間がかかります）";
      uri = await uploadBlob(selectedFile, selectedFile.name);
      if (thumbnailBlob && !thumb) {
        status.textContent = "サムネイルをアップロード中…";
        thumb = await uploadBlob(thumbnailBlob, "thumbnail.jpg");
      }
    }
    if (!uri) { alert("動画ファイルを選ぶか、URIを指定してください"); return; }
    const registry = new ethers.Contract(CFG.contracts.registry, REGISTRY_ABI, signer);
    status.textContent = "レジストリに登録中…ウォレットで署名してください";
    const tx = await registry.registerVideo(
      $("up-title").value.trim() || "無題", uri, thumb, selectedDuration
    );
    const receipt = await tx.wait();
    if (CFG.contracts.videoName) {
      try {
        const topic2 = ethers.id("VideoRegistered(uint256,address,string,string)");
        const log2 = receipt.logs.find((l) => l.topics[0] === topic2);
        status.textContent = "動画をGupiNameへ紐付け中…署名してください";
        await linkVideoToPrimary(BigInt(log2.topics[1]));
      } catch (e) { /* 紐付け失敗でも投稿は完了 */ }
    }
    if ($("up-no-revenue").checked) {
      if (!CFG.contracts.monetization) {
        status.textContent = "投稿完了。ただし収益オフ設定の契約が未デプロイのため、設定はまだ記録されていません。";
      } else {
        const topic = ethers.id("VideoRegistered(uint256,address,string,string)");
        const log = receipt.logs.find((l) => l.topics[0] === topic);
        const videoId = BigInt(log.topics[1]);
        const m = new ethers.Contract(CFG.contracts.monetization, MONETIZATION_ABI, signer);
        status.textContent = "収益オフ設定を記録中…署名してください";
        try {
          await (await m.setNoRevenue(videoId, true)).wait();
          status.textContent = "投稿が完了しました（収益を受け取らない設定）。";
        } catch (e) {
          status.textContent = "投稿は完了しましたが、収益オフ設定だけ記録できませんでした。チャンネル画面から後で設定できます。";
        }
      }
    } else {
      status.textContent = "投稿が完了しました。";
    }
    selectedFile = null;
    await loadVideos();
    showView("home");
  } catch (e) {
    status.textContent = e.shortMessage || e.message;
  } finally {
    btn.disabled = false;
  }
});
$("up-pinata").value = localStorage.getItem("pinataJwt") || "";

// ---------- channel ----------
async function loadChannel() {
  if (!account || !live.registry()) return;
  try {
    const registry = new ethers.Contract(CFG.contracts.registry, REGISTRY_ABI, readProvider);
    const [name, avatar] = await registry.channels(account);
    $("ch-name").value = name; $("ch-avatar").value = avatar;
    if (name) $("channel-title").textContent = name;
    $("channel-handle").textContent = shortAddr(account);
    if (avatar && resolveURI(avatar)) {
      const img = document.createElement("img");
      img.src = resolveURI(avatar); img.alt = "";
      $("channel-avatar").replaceChildren(img);
    }
    if (live.gupiName()) {
      try {
        const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
        const primary = await gn.primaryName(account);
        if (primary) {
          $("channel-handle").textContent = "@" + primary + " ・ " + shortAddr(account);
          if (!name) $("channel-title").textContent = "@" + primary;
        }
      } catch {}
    }
    if (live.subs()) {
      const subs = new ethers.Contract(CFG.contracts.subscriptions, SUBS_ABI, readProvider);
      const price = await subs.priceOf(account);
      if (price > 0n) $("ch-price").value = ethers.formatEther(price);
    }
    const ids = await registry.creatorVideoIds(account);
    const mine = await Promise.all(ids.map(async (id) => {
      const v = await registry.getVideo(id);
      return { id: id.toString(), title: v.title, creator: v.creator, contentURI: v.contentURI, thumbnailURI: v.thumbnailURI, durationSec: Number(v.durationSec), createdAt: Number(v.createdAt), hidden: v.hidden };
    }));
    $("channel-count").textContent = "動画 " + mine.filter((v) => !v.hidden).length + " 本";
    renderGrid($("my-videos"), mine.reverse(), { deletable: true });
  } catch (e) { $("ch-status").textContent = e.message; }
}
$("ch-save").addEventListener("click", async () => {
  if (!requireWallet() || !live.registry()) { alert("レジストリ未デプロイです"); return; }
  if (!(await requireName())) return;
  try {
    await ensureWriteChain();
    const registry = new ethers.Contract(CFG.contracts.registry, REGISTRY_ABI, signer);
    await (await registry.setChannel($("ch-name").value.trim(), $("ch-avatar").value.trim())).wait();
    $("ch-status").textContent = "チャンネルを保存しました。";
  } catch (e) { alert(e.shortMessage || e.message); }
});
$("ch-price-save").addEventListener("click", async () => {
  if (!requireWallet() || !live.subs()) { alert("購読コントラクト未デプロイです"); return; }
  if (!(await requireName())) return;
  try {
    await ensureWriteChain();
    const subs = new ethers.Contract(CFG.contracts.subscriptions, SUBS_ABI, signer);
    await (await subs.setPrice(ethers.parseEther($("ch-price").value || "0"))).wait();
    $("ch-status").textContent = "購読価格を設定しました。";
  } catch (e) { alert(e.shortMessage || e.message); }
});

// ---------- GupiName ----------
async function loadGupiName() {
  const el = $("gn-current");
  if (!live.gupiName()) { el.textContent = "GupiNameはまだデプロイされていません。"; return; }
  if (!account) { el.textContent = "ウォレット接続で保有状況を表示します。"; return; }
  const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
  const primary = await gn.primaryName(account);
  el.textContent = primary ? `あなたのtestGupiName: @${primary}` : "testGupiName未取得です。投稿とGUPI操作には取得が必要です。";
  const img = $("gn-nft-img");
  if (primary && img) {
    try {
      const uri = await gn.tokenURI(await gn.tokenIdOf(primary));
      const meta = JSON.parse(atob(uri.split(",")[1]));
      img.src = meta.image;
      img.hidden = false;
    } catch { img.hidden = true; }
  } else if (img) img.hidden = true;
}
$("gn-check").addEventListener("click", async () => {
  const name = $("gn-name").value.trim();
  if (!live.gupiName()) { alert("GupiName未デプロイです"); return; }
  try {
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const available = await gn.isAvailable(name);
    const price = await gn.priceForLength(name.length);
    console.log("gn-check", CFG.contracts.gupiName, name, available, price.toString());
    $("gn-status").textContent = available
      ? `@${name} は取得できます。価格 ${fmtGuppy(price)}（全額バーン）`
      : `@${name} は取得できません（使用中か、文字種・長さが不正です）`;
  } catch (e) { $("gn-status").textContent = "エラー: " + (e.shortMessage || e.message) + " / 契約 " + CFG.contracts.gupiName; }
});
$("gn-claim").addEventListener("click", async () => {
  if (!requireWallet() || !requireToken() || !live.gupiName()) { alert("GupiName未デプロイです"); return; }
  const name = $("gn-name").value.trim();
  try {
    await ensureWriteChain();
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const avail = await gn.isAvailable(name); if (!avail) { alert("その名前は取得できません（契約 " + CFG.contracts.gupiName.slice(0,10) + "… / 入力 [" + name + "]）"); return; }
    const price = await gn.priceForLength(name.length);
    if (!confirm(`@${name} を ${fmtGuppy(price)} で取得します。代金は全額バーンされ、返金はありません。`)) return;
    const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, signer);
    const allowance = await token.allowance(account, CFG.contracts.gupiName);
    if (allowance < price) {
      $("gn-status").textContent = "承認を送信中…";
      await (await token.approve(CFG.contracts.gupiName, price)).wait();
    }
    const gnW = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, signer);
    const tx = await gnW.claim(name);
    $("gn-status").textContent = "取得を送信中… " + tx.hash;
    await tx.wait();
    $("gn-status").textContent = `@${name} を取得しました。`;
    await loadGupiName(); refreshBalance();
  } catch (e) { alert(e.shortMessage || e.message); }
});

// ---------- token page ----------
async function loadTokenPage() {
  const el = $("token-live");
  const cards = [];
  if (live.token()) {
    const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, readProvider);
    cards.push(["総供給", fmtGuppy(await token.totalSupply())]);
    cards.push(["トークン", shortAddr(CFG.contracts.token)]);
  } else {
    cards.push(["トークン", CFG.tokenSymbol || "未発行"]);
  }
  if (live.pool() && live.token()) {
    const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, readProvider);
    const pool = new ethers.Contract(CFG.contracts.rewardPool, POOL_ABI, readProvider);
    const balance = await token.balanceOf(CFG.contracts.rewardPool);
    const budget = await pool.previewBudget();
    const epoch = await pool.currentEpoch();
    const claimed = await pool.epochClaimed(epoch);
    cards.push(["報酬プール残高", fmtGuppy(balance)]);
    cards.push(["今日の放出上限", fmtGuppy(budget)]);
    cards.push(["今日の請求済み", fmtGuppy(claimed)]);
    runSimulator(Number(ethers.formatEther(balance)));
  } else {
    cards.push(["報酬プール", "未デプロイ"]);
    runSimulator(16_800_000);
  }
  el.innerHTML = cards.map(([k, v]) => `<div class="stat"><div class="note">${k}</div><div class="v">${v}</div></div>`).join("");
}
function runSimulator(poolStart) {
  const recycle = Number($("sim-recycle").value || 0);
  let pool = poolStart, paid = 0;
  for (let day = 0; day < 3650; day++) {
    const release = pool * 0.0005;
    paid += release;
    pool = pool - release + recycle;
  }
  $("sim-result").textContent =
    `プール開始 ${poolStart.toLocaleString()} GUPI、1日の還流 ${recycle.toLocaleString()} GUPI の場合、` +
    `10年で放出合計 約${Math.round(paid).toLocaleString()} GUPI、10年後の残り 約${Math.round(pool).toLocaleString()} GUPI。` +
    `放出は残高の0.05%なので、還流ゼロでもプールが尽きることはありません。`;
}
$("sim-recycle").addEventListener("input", () => loadTokenPage().catch(() => {}));

async function loadOwnedNames() {
  const box = $("gn-owned");
  if (!box) return;
  box.replaceChildren();
  if (!account || !live.gupiName()) { box.textContent = "接続すると保有名前が表示されます。"; return; }
  try {
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const primary = await gn.primaryName(account);
    const transferTopic = ethers.id("Transfer(address,address,uint256)");
    const toTopic = ethers.zeroPadValue(account, 32);
    const latest = await readProvider.getBlockNumber();
    const logs = [];
    for (let from = Math.max(0, latest - 200000); from <= latest; from += 9000) {
      const chunk = await readProvider.getLogs({
        address: CFG.contracts.gupiName, topics: [transferTopic, null, toTopic],
        fromBlock: from, toBlock: Math.min(latest, from + 8999),
      }).catch(() => []);
      logs.push(...chunk);
    }
    const ids = [...new Set(logs.map((l) => l.topics[3]))];
    const owned = (await Promise.all(ids.map(async (idHex) => {
      const tokenId = BigInt(idHex);
      try {
        const owner = await gn.ownerOf(tokenId);
        if (owner.toLowerCase() !== account.toLowerCase()) return null;
        const uri = await gn.tokenURI(tokenId);
        const meta = JSON.parse(atob(uri.split(",")[1]));
        return { name: meta.name.replace(/^@/, ""), image: meta.image };
      } catch { return null; }
    }))).filter(Boolean);
    let shown = 0;
    for (const { name, image } of owned) {
      const meta = { image };
      const row = document.createElement("div");
      row.className = "owned-row";
      const img = document.createElement("img");
      img.src = meta.image; img.alt = "";
      const label = document.createElement("span");
      label.textContent = "@" + name + (name === primary ? "（使用中）" : "");
      row.append(img, label);
      if (name !== primary) {
        const btn = document.createElement("button");
        btn.textContent = "この名前を使う";
        btn.addEventListener("click", async () => {
          try {
            await ensureWriteChain();
            const gnW = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, signer);
            await (await gnW.setPrimary(name)).wait();
            showToast("@" + name + " に切り替えました");
            await loadGupiName(); await loadChannel();
          } catch (e) { alert(e.shortMessage || e.message); }
        });
        row.appendChild(btn);
      }
      box.appendChild(row);
      shown++;
    }
    if (!shown) box.textContent = "まだ名前を持っていません。";
  } catch (e) { box.textContent = "保有名前の取得に失敗: " + e.message; }
}

async function gnDepositFlow(withdraw) {
  if (!requireWallet() || !requireToken() || !live.gupiName()) { alert("未設定です"); return; }
  const amount = $("gn-deposit-amount").value;
  if (!amount || Number(amount) <= 0) { alert("金額を入れてください"); return; }
  try {
    await ensureWriteChain();
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const name = await gn.primaryName(account);
    if (!name) { alert("先にtestGupiNameを取得してください"); return; }
    const value = ethers.parseEther(amount);
    if (!withdraw) {
      const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, signer);
      if ((await token.allowance(account, CFG.contracts.gupiName)) < value) {
        await (await token.approve(CFG.contracts.gupiName, value)).wait();
      }
    }
    const gnW = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, signer);
    await (await (withdraw ? gnW.withdraw(name, value) : gnW.deposit(name, value))).wait();
    showToast(withdraw ? "引き出しました" : "デポジットしました");
    await loadGupiName(); refreshBalance();
  } catch (e) { alert(e.shortMessage || e.message); }
}
$("gn-deposit").addEventListener("click", () => gnDepositFlow(false));
$("gn-withdraw").addEventListener("click", () => gnDepositFlow(true));

// ---------- init ----------
(function init() {
  const missing = [];
  if (!live.token()) missing.push("トークン未発行");
  if (!live.registry()) missing.push("動画レジストリ未デプロイ");
  if (!live.pool()) missing.push("報酬プール未デプロイ");
  if (!CFG.rewardSignerUrl) missing.push("報酬署名サービス未設定");
  if (missing.length) banner("現在の状態: " + missing.join(" / ") + "。視聴報酬の受け取りは署名サービスの開始後に有効になります。");
  loadVideos().then(() => {
    const vid = new URLSearchParams(location.search).get("v");
    if (vid !== null) {
      const found = videos.find((x) => String(x.id) === vid);
      if (found) openWatch(found);
    }
  }).catch((e) => banner("動画一覧の取得に失敗: " + e.message));
  loadTokenPage().catch(() => {});
  loadGupiName().catch(() => {});
})();

$("switch-account").addEventListener("click", async () => {
  try {
    await window.ethereum.request({
      method: "wallet_requestPermissions",
      params: [{ eth_accounts: {} }],
    });
    const accounts = await window.ethereum.request({ method: "eth_accounts" });
    if (accounts[0] && accounts[0].toLowerCase() !== account.toLowerCase()) {
      localStorage.removeItem("gupitube-session");
      location.reload();
    }
  } catch (e) { alert(e.shortMessage || e.message); }
});

// ---------- mobile drawer ----------
(function () {
  const nav = document.querySelector("header nav");
  const wallet = document.querySelector("header .wallet");
  const header = document.querySelector("header");
  const backdrop = $("drawer-backdrop");
  const mq = window.matchMedia("(max-width: 640px)");
  function place() {
    if (mq.matches) nav.appendChild(wallet);
    else header.appendChild(wallet);
  }
  function closeDrawer() {
    nav.classList.remove("open");
    backdrop.hidden = true;
  }
  $("menu-btn").addEventListener("click", () => {
    nav.classList.add("open");
    backdrop.hidden = false;
  });
  backdrop.addEventListener("click", closeDrawer);
  nav.querySelectorAll("[data-nav]").forEach((el) =>
    el.addEventListener("click", closeDrawer));
  mq.addEventListener("change", () => { place(); closeDrawer(); });
  place();
})();

function showToast(msg) {
  let t = $("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 3000);
}

// ---------- channel marketplace (beta) ----------
const MARKET_ABI = [
  "function list(uint256,uint256,uint64)",
  "function delist(uint256)",
  "function buy(uint256)",
  "function listings(uint256) view returns (address,uint256,uint64)",
  "function listedTokenIds() view returns (uint256[])",
];
async function loadMarket() {
  const box = $("market-list");
  if (!CFG.contracts.marketplace) { box.textContent = "マーケットプレイス契約は未デプロイです（β版準備中）。"; return; }
  const mkt = new ethers.Contract(CFG.contracts.marketplace, MARKET_ABI, readProvider);
  const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
  const ids = await mkt.listedTokenIds();
  box.innerHTML = "";
  let shown = 0;
  for (const tokenId of ids) {
    const [seller, price, expiry] = await mkt.listings(tokenId);
    if (seller === ethers.ZeroAddress || Number(expiry) < Date.now() / 1000) continue;
    const uri = await gn.tokenURI(tokenId);
    const meta = JSON.parse(atob(uri.split(",")[1]));
    const name = meta.name.replace(/^@/, "");
    const deposit = await gn.depositOf(name);
    let videoCount = "-";
    if (CFG.contracts.videoName) {
      const vn = new ethers.Contract(CFG.contracts.videoName, VIDEONAME_ABI, readProvider);
      videoCount = (await vn.videosOfName(tokenId)).length;
    }
    const card = document.createElement("div");
    card.className = "owned-row";
    const img = document.createElement("img"); img.src = meta.image; img.alt = "";
    const label = document.createElement("span");
    label.textContent = `@${name} / ${fmtGuppy(price)} testGUPI / 動画 ${videoCount} 本 / デポジット ${fmtGuppy(deposit)} testGUPI（購入で移転） / 売り手 ${shortAddr(seller)}`;
    card.append(img, label);
    if (account && seller.toLowerCase() === account.toLowerCase()) {
      const btn = document.createElement("button");
      btn.textContent = "出品を取り消す";
      btn.addEventListener("click", async () => {
        try {
          await ensureWriteChain();
          const m = new ethers.Contract(CFG.contracts.marketplace, MARKET_ABI, signer);
          await (await m.delist(tokenId)).wait();
          showToast("出品を取り消しました"); loadMarket();
        } catch (e) { alert(e.shortMessage || e.message); }
      });
      card.appendChild(btn);
    } else {
      const btn = document.createElement("button");
      btn.textContent = "購入する";
      btn.addEventListener("click", async () => {
        if (!requireWallet() || !(await requireName())) return;
        if (!confirm(`@${name} を ${fmtGuppy(price)} testGUPI で購入します。デポジット残高も移転します。よろしいですか？`)) return;
        try {
          await ensureWriteChain();
          const token = new ethers.Contract(CFG.contracts.token, TOKEN_ABI, signer);
          if ((await token.allowance(account, CFG.contracts.marketplace)) < price) {
            await (await token.approve(CFG.contracts.marketplace, price)).wait();
          }
          const m = new ethers.Contract(CFG.contracts.marketplace, MARKET_ABI, signer);
          await (await m.buy(tokenId)).wait();
          showToast("購入が完了しました"); loadMarket();
        } catch (e) { alert(e.shortMessage || e.message); }
      });
      card.appendChild(btn);
    }
    box.appendChild(card);
    shown++;
  }
  if (!shown) box.textContent = "出品中のチャンネルはありません。";
}
$("mkt-list-btn").addEventListener("click", async () => {
  if (!requireWallet() || !(await requireName())) return;
  if (!CFG.contracts.marketplace) { alert("マーケットプレイス契約が未デプロイです"); return; }
  const name = $("mkt-name").value.trim().replace(/^@/, "");
  const priceInput = $("mkt-price").value;
  if (!name || !priceInput || Number(priceInput) <= 0) { alert("名前と価格を入れてください"); return; }
  if (!confirm("売却するとデポジット残高も買い手へ移ります。出品しますか？")) return;
  try {
    await ensureWriteChain();
    const gn = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, readProvider);
    const tokenId = await gn.tokenIdOf(name);
    const gnW = new ethers.Contract(CFG.contracts.gupiName, GUPINAME_ABI, signer);
    $("mkt-status").textContent = "マーケットへの承認を送信中…";
    await (await gnW.approve(CFG.contracts.marketplace, tokenId)).wait();
    const m = new ethers.Contract(CFG.contracts.marketplace, MARKET_ABI, signer);
    const expiry = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
    $("mkt-status").textContent = "出品を送信中…";
    await (await m.list(tokenId, ethers.parseEther(priceInput), expiry)).wait();
    $("mkt-status").textContent = "出品しました（30日間）。";
    loadMarket();
  } catch (e) { $("mkt-status").textContent = e.shortMessage || e.message; }
});

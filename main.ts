// BTC Ledger bot v2 (V-D) — buy-and-hold berpelindung + guard re-arm.
//
// Protokol: agent-fun/btc-ledger/v1. Membaca satu candle JSON per baris dari
// stdin, menjawab tepat satu keputusan JSON per baris di stdout, lalu exit
// saat stdin tutup. Tanpa network, tanpa randomness, tanpa jam/waktu: semua
// keputusan adalah fungsi deterministik murni dari baris-baris input.
// Seluruh aritmetika harga memakai BigInt (integer eksak), jadi dua run
// pada candle yang sama memberi jawaban byte-identik di tiap baris.
//
// Strategi (lihat STRATEGY.md): beli 34/33/33% di langkah 0 (ETH/SOL/RAY),
// lalu hold. Exit hanya bila trailing stop 5% per aset kena atau guard
// drawdown global 3% atas ekuitas trip. Tanpa re-entry, tanpa rotasi,
// tanpa jadwal hardcode. Guard yang trip DISARM lalu re-arm bila ekuitas
// pulih ke >=99% puncak — menghilangkan lockout permanen v1. Tracking
// posisi sadar-dust: nilai posisi <0,1% ekuitas dianggap tidak pegang.
//
// Revisi (9 Des 2026): validasi runtime tiap candle — aset harus dikenal,
// harga open/close harus bilangan positif hingga — plus clamp ukuran trade
// ke 20–100% (aturan harness). Baris yang gagal validasi dijawab hold
// tanpa mengubah state. Pada data valid perilaku tidak berubah sedikit pun.

import * as fs from "node:fs";

// ---- Parameter (riset v2, 9 Des 2026: V-D, bukan tuning dev) ----
const BUY_PCT: Record<string, number> = { ETH: 34, SOL: 33, RAY: 33 };
const TRAIL_PCT = 5; // trailing stop: jual bila close < 95% puncak posisi
const GUARD_PCT = 3; // guard: jual semua bila ekuitas < 97% puncak ekuitas
const GUARD_REARM_PCT = 99; // re-arm guard bila ekuitas >= 99% puncak
const DUST_PCT_NUM = 1; // dust: nilai posisi < 0,1% ekuitas = tidak pegang
const DUST_PCT_DEN = 1000;
const PBTC = 10n ** 12n;
const START_PBTC = PBTC;

const ASSETS = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof ASSETS)[number];

interface AssetState {
  entered: boolean; // sudah pernah buy (entry hanya sekali, langkah 0)
  pos: boolean; // sedang pegang posisi (bukan dust)
  peak: bigint; // puncak close sejak entry
}

interface Pending {
  asset: Asset;
  side: "buy" | "sell";
  amount: bigint; // buy: spend pBTC; sell: kuantitas (10^-12 unit)
}

const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;
const valueOf = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;

const state = new Map<Asset, AssetState>();
for (const a of ASSETS) {
  state.set(a, { entered: false, pos: false, peak: 0n });
}

// ---- Cermin ledger (aproksimasi, hanya untuk guard drawdown global) ----
// Fill diterapkan malas per aset saat baris aset itu tiba (open candle
// berikutnya), persis seperti aturan harness. Galat cermin vs ekuitas
// harness terukur <= ~0,1% pada window dev, jauh di bawah ambang guard 3%.
let mBtc = START_PBTC;
const mQty = new Map<Asset, bigint>([
  ["ETH", 0n],
  ["SOL", 0n],
  ["RAY", 0n],
]);
const mLatest = new Map<Asset, bigint>();
let mPending: Pending[] = [];
let eqPeak = START_PBTC;
let guardArmed = true;
let guardLatched = false;

function mirrorEquity(): bigint {
  let e = mBtc;
  for (const a of ASSETS) {
    const q = mQty.get(a)!;
    if (q > 0n) e += valueOf(q, mLatest.get(a)!);
  }
  return e;
}

// Nilai posisi <0,1% ekuitas dianggap tidak pegang (dust): jual 100%
// menyisakan residu debu karena double-flooring, dan `qty > 0` residu itu
// tidak boleh merusak tracking posisi.
function isHolding(asset: Asset, eq: bigint): boolean {
  const q = mQty.get(asset)!;
  if (q <= 0n) return false;
  const v = valueOf(q, mLatest.get(asset)!);
  return v * BigInt(DUST_PCT_DEN) >= eq * BigInt(DUST_PCT_NUM);
}

function applyFills(asset: Asset, openPx: bigint): void {
  const rest: Pending[] = [];
  for (const p of mPending) {
    if (p.asset !== asset) {
      rest.push(p);
      continue;
    }
    if (p.side === "buy") {
      const q = (afterFee(p.amount) * PBTC) / openPx;
      if (q === 0n) continue; // ditolak harness (zero_qty): tanpa efek
      mBtc -= p.amount;
      mQty.set(asset, mQty.get(asset)! + q);
    } else {
      const gross = valueOf(p.amount, openPx);
      mBtc += afterFee(gross);
      const left = mQty.get(asset)! - p.amount;
      // Dust close: sisa residu di bawah 0,1% ekuitas di-nol-kan di cermin.
      const eqAfter = mirrorEquity();
      const dustLeft =
        left > 0n &&
        valueOf(left, openPx) * BigInt(DUST_PCT_DEN) <
          eqAfter * BigInt(DUST_PCT_NUM);
      mQty.set(asset, dustLeft ? 0n : left);
    }
  }
  mPending = rest;
}

function decide(line: string): string {
  let msg: {
    asset: string;
    t: number;
    open: string;
    high: string;
    low: string;
    close: string;
  };
  try {
    msg = JSON.parse(line);
  } catch {
    return '{"action":"hold"}';
  }
  // Validasi runtime: hanya candle yang dikenal dan bernilai hingga yang
  // diproses. Aset tak dikenal, timestamp tak-hingga, atau harga
  // open/close nol-negatif / tak-ter-parse dijawab hold TANPA mengubah
  // state — data dev yang valid tidak terpengaruh sama sekali.
  if (!ASSETS.includes(msg.asset as Asset)) return '{"action":"hold"}';
  if (typeof msg.t !== "number" || !Number.isFinite(msg.t)) {
    return '{"action":"hold"}';
  }
  const asset = msg.asset as Asset;
  const st = state.get(asset);
  if (st === undefined) return '{"action":"hold"}';
  let close: bigint;
  let openPx: bigint;
  try {
    close = BigInt(msg.close);
    openPx = BigInt(msg.open);
  } catch {
    return '{"action":"hold"}';
  }
  if (close <= 0n || openPx <= 0n) return '{"action":"hold"}';
  // Ukuran trade dijaga dalam 20–100% (aturan harness). BUY_PCT 34/33/33
  // sudah di dalam rentang, jadi clamp ini no-op pada data valid —
  // pengaman saja.
  const pct = Math.min(100, Math.max(20, BUY_PCT[asset]));

  // 1. Fill malas untuk aset ini pada open candle ini.
  applyFills(asset, openPx);
  mLatest.set(asset, close);

  // 2. Ekuitas cermin + guard drawdown global (dengan re-arm).
  const eq = mirrorEquity();
  if (eq > eqPeak) eqPeak = eq;
  if (guardArmed && eq * 100n < eqPeak * BigInt(100 - GUARD_PCT)) {
    // Guard trip: jual semua, lalu DISARM (bukan latch + cooldown).
    guardArmed = false;
    guardLatched = true;
  } else if (!guardArmed && eq * 100n >= eqPeak * BigInt(GUARD_REARM_PCT)) {
    // Ekuitas pulih ke >=99% puncak: guard re-arm.
    guardArmed = true;
    guardLatched = false;
  }

  // 3. Keputusan.
  let action: string = '{"action":"hold"}';
  if (guardLatched) {
    // Guard trip: jual semua posisi, tanpa beli lagi.
    if (st.pos && isHolding(asset, eq)) {
      action = '{"action":"sell","pct":100}';
    } else {
      st.pos = false;
    }
  } else if (st.pos) {
    const trailing = close * 100n < st.peak * BigInt(100 - TRAIL_PCT);
    if (trailing && isHolding(asset, eq)) {
      action = '{"action":"sell","pct":100}';
    } else if (!isHolding(asset, eq)) {
      st.pos = false; // posisi tinggal dust: anggap sudah keluar
    } else if (close > st.peak) {
      st.peak = close;
    }
  } else if (!st.entered) {
    // Entry langkah 0: beli sekali per aset, tanpa warmup/filter tren.
    action = `{"action":"buy","pct":${pct}}`;
    st.entered = true;
    st.pos = true;
    st.peak = close;
  }

  // 4. Cerminkan keputusan (aturan penolakan yang sama dengan harness).
  //    Bila cermin menolak, keputusan dibatalkan menjadi hold.
  if (action.startsWith('{"action":"buy"')) {
    const want = (eq * BigInt(pct)) / 100n;
    const waiting = mPending.reduce(
      (s, p) => (p.side === "buy" ? s + p.amount : s),
      0n,
    );
    if (want <= mBtc - waiting) {
      mPending.push({ asset, side: "buy", amount: want });
    } else {
      action = '{"action":"hold"}';
      st.entered = false;
      st.pos = false;
    }
  } else if (action.startsWith('{"action":"sell"')) {
    const selling = mPending.reduce(
      (s, p) => (p.side === "sell" && p.asset === asset ? s + p.amount : s),
      0n,
    );
    const left = mQty.get(asset)! - selling;
    if (left <= 0n || !isHolding(asset, eq)) {
      action = '{"action":"hold"}';
      st.pos = false;
    } else {
      const want = (eq * 100n) / 100n;
      const q = (want * PBTC) / close;
      if (q === 0n) {
        action = '{"action":"hold"}';
        st.pos = false;
      } else {
        mPending.push({ asset, side: "sell", amount: q >= left ? left : q });
        st.pos = false;
      }
    }
  }
  return action;
}

// ---- Loop stdin/stdout lockstep (sinkron: jawab tiap baris sebelum lanjut) ----
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buf += chunk;
  let i = buf.indexOf("\n");
  while (i !== -1) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (line.length > 0) {
      fs.writeSync(1, decide(line) + "\n");
    }
    i = buf.indexOf("\n");
  }
});
process.stdin.on("end", () => {
  process.exit(0);
});

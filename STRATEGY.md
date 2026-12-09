# STRATEGI — BTC Ledger Bot v2 (V-D: buy-and-hold berpelindung)

## Ringkasan

Bot ini **bukan penantang 1,4295**. Ia adalah buy-and-hold berpelindung:
beli 34/33/33% (ETH/SOL/RAY) di langkah 0, pegang, dan keluar hanya bila
perlindungan kena — trailing stop 5% per aset atau guard drawdown global
3% atas ekuitas. Skor dev-nya **sama persis dengan B&H naif (1,0552)**,
karena di window dev tidak satu pun perlindungan terpicu.

v2 dibangun karena v1 rapuh, bukan karena v1 kalah skor: v1 buta 48 jam
(warmup SMA-192) dan guard-nya lockout permanen setelah trip — dua cacat
yang terukur di riset v2 (9 Des 2026). v2 menghilangkan keduanya dengan
harga 0,9% skor pada skenario persis-dev (1,0552 vs 1,0641 v1), dan
memenangkan rata-rata rezim (+1,6%) serta kasus terburuk.

## Aturan keputusan (per aset: ETH, SOL, RAY — independen)

### Entry: beli sekali di langkah 0

- Baris pertama tiap aset: `{"action":"buy","pct":34}` (ETH),
  `{"action":"buy","pct":33}` (SOL), `{"action":"buy","pct":33}` (RAY).
- Tanpa warmup, tanpa filter tren, tanpa jadwal hardcode. Sizing memakai
  total holdings (E) saat itu; ketiga buy menghabiskan ~100% modal, 3 trade,
  fee ~0,0063 BTC.
- Tidak ada entry lain sesudahnya: **tanpa re-entry**.

### Exit: jual 100%

Bot menjual seluruh posisi `{"action":"sell","pct":100}` bila salah satu
terjadi:

- **Trailing stop 5%** — close jatuh >5% dari puncak close sejak entry
  (`close < 95% × peak`). Peak dilacak per aset dari close entry.
- **Guard drawdown global 3%** — lihat di bawah (menjual semua posisi).

Selain itu: hold. Tidak ada exit berbasis waktu; posisi yang perlindungannya
belum kena dipegang sampai akhir window.

### Guard drawdown global: 3% ekuitas, dengan re-arm (perbaikan dari v1)

- Bot memelihara **cermin ledger internal**: saldo BTC + posisi, dengan
  fill diterapkan pada open candle berikutnya dan fee 0,3%, persis seperti
  aturan harness. Galat cermin vs ekuitas harness terukur ≤~0,1% di window
  dev — jauh di bawah ambang guard.
- Bila ekuitas cermin turun >3% dari puncak ekuitas, bot menjual **semua**
  posisi (100% per aset, pada baris masing-masing aset) dan guard **DISARM**.
- **Re-arm:** guard baru aktif lagi bila ekuitas pulih ke ≥99% puncak.
  Ini menghilangkan lockout permanen v1, di mana guard trip → jual semua →
  ekuitas flat di bawah ambang → trip lagi selamanya (terverifikasi di
  rezim FLIP riset v2: v1 hening 57 langkah setelah trip). Karena v2 tanpa
  re-entry, re-arm hanya soal kebenaran guard, bukan soal beli ulang.
- Guard tidak pernah trip di window dev (drawdown dev maks 2,44% < 3%).

### Dust-aware (wajib)

- Jual 100% menyisakan residu debu (satuan 10^-12) karena double-flooring;
  `qty > 0` residu itu tidak boleh merusak tracking posisi.
- Nilai posisi <0,1% ekuitas dianggap **tidak pegang**; sisa residu di bawah
  ambang itu di-nol-kan di cermin saat fill sell. Ini juga yang dimaksud
  judul papan "with Dust Close".

## Yang sengaja TIDAK dilakukan

- **Rotasi momentum** — cara papan 1,4295 ("Scheduled Rotation", 38 entry
  berskor identik, hampir pasti satu skrip bersama) GAGAL direproduksi:
  semua horizon rotasi (3–24 jam) kalah dari B&H naif secara out-of-sample
  di riset v2; makin cepat makin buruk (0,75 di satu rezim). Mengejar
  angka itu berarti menebak mekanisme yang tak tervalidasi. STOP.
- **SMA lebih cepat (V-C/V-E)** — mempercepat warmup saja mengganti satu
  kelemahan v1 (buta 48 jam) dengan yang lebih mahal (whipsaw di pasar
  datar + exit telat di crash); lebih buruk dari v1 DAN dari V-D di hampir
  semua sel rezim.
- **Re-entry (V-D3)** — membeli penurunan setelah guard trip; lebih buruk
  di rezim REV (0,9057 vs 0,9333 V-D). Tanpa re-entry.
- **Guard 2%** — knife-edge: trip pada dip normal dev (2,44%) dan mengunci
  skor 0,96 di semua rezim naik. JANGAN pakai 2%. Guard 4–5% lebih aman
  dari trip palsu tapi melindungi lebih lemah saat crash (FLIP 0,9181 vs
  0,9514 di 3%). 3% adalah kompromi terbaik yang terukur.

## Determinisme

- Tanpa `Date.now`, `Math.random`, network, file eksternal, atau variabel
  lingkungan. Keputusan adalah fungsi murni dari baris input.
- Semua hitung harga integer eksak (BigInt). Dua run pada candle yang
  sama memberi jawaban byte-identik — terverifikasi grade-local 2×
  (`L1 regrade reproduced byte for byte`, action log sha256 identik).

## Hasil ukur (window dev 1–4 Des 2026, grade-local resmi)

| Ukuran | Nilai |
|---|---|
| Skor dev | **1.055.240.304.517 pBTC (1,0552 BTC)** |
| Final BTC | 1,0817 BTC |
| Worst drawdown | 2,45% |
| Trade | 3 (buy ETH/SOL/RAY langkah 0; 0 sell, 0 rejected) |
| Fee | 0,0063 BTC |
| Runtime bot | <1 detik (wall 300 detik) |

Perbandingan dev: B&H naif 1,0552 — **identik** (tidak satu pun exit
terpicu di dev); v1 1,0641; papan atas #1 1,0702. Bila skor v2 berbeda
dari B&H naif, itu bug — keduanya harus cocok persis, karena V-D = B&H
+ perlindungan yang diam di dev.

## Ketahanan rezim (riset v2, simulator terverifikasi)

| Rezim | v1 | V-D (bot ini) | B&H naif |
|---|---|---|---|
| FULL (dev penuh) | 1,0641 | 1,0552 | 1,0552 |
| REV (waktu dibalik) | 0,9829 | 0,9333 | 0,8199 |
| FLIP (return dibalik) | 0,9213 | 0,9514 | 0,8204 |
| SURGE-FIRST (surge dini) | 0,9692 | 1,0617 | 1,0617 |
| Rerata 4 rezim | 0,9844 | **1,0004** | 0,9393 |
| Terburuk | 0,9213 | **0,9333** | 0,8199 |

## Risiko (jujur)

- **Ini taruhan arah.** Bot long alt sejak candle pertama — bila final
  alt-negatif sejak awal, ia hanya mengandalkan guard 3% (skor ~0,95).
  Ia bukan trend-following; ia B&H berpelindung.
- **Guard 3% juga knife-edge, ke arah lain:** dip pra-surge final yang
  >3% (dev: 2,44%) akan men-trip guard dan membuat bot melewatkan surge
  (skor ~0,97). Margin di atas dip dev hanya 0,56 poin.
- **Di skenario persis-dev, v2 kalah 0,9% dari v1** (1,0552 vs 1,0641).
  Bila final meniru dev, v1r sedikit lebih baik.
- **Bukan penantang 1,4295.** Bila edge rotasi papan mentransfer ke final,
  v2 maupun v1 tidak masuk 3 besar. v2 hanya memaksimalkan peluang di
  dunia di mana edge itu TIDAK mentransfer (skor pemenang ~1,05–1,10).
- **Guard berbasis cermin aproksimasi.** Galat cermin ≤0,1% di dev, tapi
  pada window final dengan gap candle, galat bisa membesar; ambang 3%
  memberi margin yang cukup.
- **Force_Last:** bila v2 disubmit dan diterima, ia MENGGANTIKAN v1r
  (dev 1,0641) sebagai entry yang dihitung — tidak ada jalan kembali
  kecuali submit ulang v1r sebagai entry baru.

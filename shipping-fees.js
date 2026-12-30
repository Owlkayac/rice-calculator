// 送料のテーブル。index.html（計算）と shipping-fees.html（一覧）の両方がこのファイルを読む。
// 送料を変えるときは、このファイルだけを直す。

// 都道府県から送料グループを決めるテーブル。
const prefectureGroups = {
  北海道: "北海道・九州",
  青森県: "東北・関東・信越・北陸・東海", 岩手県: "東北・関東・信越・北陸・東海", 宮城県: "東北・関東・信越・北陸・東海", 秋田県: "東北・関東・信越・北陸・東海", 山形県: "東北・関東・信越・北陸・東海", 福島県: "東北・関東・信越・北陸・東海",
  茨城県: "東北・関東・信越・北陸・東海", 栃木県: "東北・関東・信越・北陸・東海", 群馬県: "東北・関東・信越・北陸・東海", 埼玉県: "埼玉県", 千葉県: "東北・関東・信越・北陸・東海", 東京都: "東北・関東・信越・北陸・東海", 神奈川県: "東北・関東・信越・北陸・東海",
  新潟県: "東北・関東・信越・北陸・東海", 富山県: "東北・関東・信越・北陸・東海", 石川県: "東北・関東・信越・北陸・東海", 福井県: "東北・関東・信越・北陸・東海", 山梨県: "東北・関東・信越・北陸・東海", 長野県: "東北・関東・信越・北陸・東海", 岐阜県: "東北・関東・信越・北陸・東海", 静岡県: "東北・関東・信越・北陸・東海", 愛知県: "東北・関東・信越・北陸・東海", 三重県: "東北・関東・信越・北陸・東海",
  滋賀県: "近畿", 京都府: "近畿", 大阪府: "近畿", 兵庫県: "近畿", 奈良県: "近畿", 和歌山県: "近畿",
  鳥取県: "中国・四国", 島根県: "中国・四国", 岡山県: "中国・四国", 広島県: "中国・四国", 山口県: "中国・四国", 徳島県: "中国・四国", 香川県: "中国・四国", 愛媛県: "中国・四国", 高知県: "中国・四国",
  福岡県: "北海道・九州", 佐賀県: "北海道・九州", 長崎県: "北海道・九州", 熊本県: "北海道・九州", 大分県: "北海道・九州", 宮崎県: "北海道・九州", 鹿児島県: "北海道・九州", 沖縄県: "沖縄県"
};

// 送料グループ × 列（1番〜4番）ごとの送料（税込・円）のテーブル。
// どの重さでどの列を使うかは、下の packagingModes で包装の種類ごとに決める。
const shippingFees = {
  "埼玉県": { "1番": 605, "2番": 797, "3番": 1050, "4番": 1303 },
  "東北・関東・信越・北陸・東海": { "1番": 610, "2番": 854, "3番": 1092, "4番": 1353 },
  "近畿": { "1番": 693, "2番": 942, "3番": 1188, "4番": 1441 },
  "中国・四国": { "1番": 818, "2番": 1045, "3番": 1314, "4番": 1556 },
  "北海道・九州": { "1番": 1023, "2番": 1265, "3番": 1507, "4番": 1760 },
  "沖縄県": { "1番": 1056, "2番": 1342, "3番": 1622, "4番": 1908 }
};

// 包装の種類（タブ）の設定。新しい種類を足すときは、ここに1つ書き足すだけでよい。
// （タブ・送料の説明・送料一覧・計算のすべてが、この設定から作られる）
//   shortName          : 結果の横に出す短い名前（例：「（簡易包装・2番）」）
//   tabLines           : タブの文字。狭い画面で折り返してよい位置ごとに分けて書く
//   title              : （省略可）正式な名前。省略すると tabLines をつなげた名前になる（特売は「埼玉産E にじのきらめき 特売」のように空白あり）
//   rules              : 合計重量から送料の列（1番〜4番）を決めるルール。
//                        上から順に見て、合計重量が maxKg 以下になった最初の行の column の送料を使う
//   freeShippingRiceKg : （省略可）お米（商品A〜F）の合計重量がこの重さ以上なら送料無料
//   priceOverrides     : （省略可）特売。{ 商品のid: 1kgあたりの税抜単価 }。書いた商品だけ、このタブの間は価格表(calc.js)の単価の代わりに使う
//   productNotes       : （省略可）特売の商品の入力欄に添える名前。{ 商品のid: "にじのきらめき" }
//   sellsMangetsumochi : （省略可）true のタブだけ、商品Fの下にマンゲツモチ（500gあたり1,300円）の入力欄が出る
const NORMAL_RULES = [
  // 〜4.5kgは1番、4.5kg超〜10kgは2番、10kg超〜20kgは3番、20kg超〜24kgは4番の送料。
  { maxKg: 4.5, column: "1番" },
  { maxKg: 10, column: "2番" },
  { maxKg: 20, column: "3番" },
  { maxKg: 24, column: "4番" }
];

// ===== 特売の設定（単価・送料無料の条件は、ここだけを直す） =====
// 消費税率は calc.js の TAX_PERCENT.food（8%）をそのまま使う。
// 送料は期間限定版と同じ（NORMAL_RULES）で、お米（商品A〜F）が3kg以上なら送料無料。
const SALE_FREE_SHIPPING_RICE_KG = 3;
// 特売の対象商品（商品のid → 入力欄に添える名前）。
const SALE_PRODUCT_NAMES = { e: "にじのきらめき", c: "ひなたの粒", f: "もち米" };
// 特売ごとの単価（円/kg・税抜）。書いた商品だけ特売価格になり、書いていない商品は通常価格のまま。
const SALE_E_UNIT_PRICE = 597;   // 埼玉産E にじのきらめき：697円 → 597円（3つの特売すべて共通）
const SALE = {
  nijinokirameki: { e: SALE_E_UNIT_PRICE },                          // 特売：Eだけ特売。Cは通常価格(697円)
  hinatanotsubu1: { e: SALE_E_UNIT_PRICE, c: 697 },                  // 特売1：E＝597円、茨城産C ひなたの粒 697円（通常価格と同じ。特売の表示のために残す）
  hinatanotsubu2: { e: SALE_E_UNIT_PRICE, c: 697, f: 1250 }          // 特売2：E＝597円、C＝697円、埼玉産F もち米 1,450円 → 1,250円
};
// 特売のタブ1つ分の設定を作る。
//   extra: （省略可）そのタブだけの設定を足す（例：{ sellsMangetsumochi: true }）
function saleMode(prices, shortName, tabLines, extra = {}) {
  const productNotes = {};
  Object.keys(prices).forEach(productId => { productNotes[productId] = SALE_PRODUCT_NAMES[productId]; });
  return {
    shortName, title: shortName, tabLines, rules: NORMAL_RULES, freeShippingRiceKg: SALE_FREE_SHIPPING_RICE_KG,
    priceOverrides: prices, productNotes, ...extra
  };
}

const packagingModes = {
  normal: { shortName: "普通", tabLines: ["普通計算"], rules: NORMAL_RULES },
  simple: {
    shortName: "簡易包装", tabLines: ["簡易包装", "計算"],
    // 〜5kgは1番、5kg超〜14kgは2番、14kg超〜24kgは3番の送料（4番は使わない）。
    rules: [
      { maxKg: 5, column: "1番" },
      { maxKg: 14, column: "2番" },
      { maxKg: 24, column: "3番" }
    ]
  },
  // 期間限定版：送料の決め方は普通計算と同じ。お米が3kg以上なら送料無料。
  limited: { shortName: "期間限定", tabLines: ["期間限定", "版"], rules: NORMAL_RULES, freeShippingRiceKg: 3 },
  // 特売：送料は期間限定版と同じ。特売の商品だけ単価が変わる（SALE を参照）。
  // 特売（にじのきらめき）のタブだけ、マンゲツモチも計算できる。
  nijinokirameki: saleMode(SALE.nijinokirameki, "埼玉産E にじのきらめき 特売", ["埼玉産E", "にじのきらめき", "特売"],
    { sellsMangetsumochi: true }),
  hinatanotsubu1: saleMode(SALE.hinatanotsubu1, "茨城産C ひなたの粒 特売1", ["茨城産C", "ひなたの粒", "特売1"]),
  hinatanotsubu2: saleMode(SALE.hinatanotsubu2, "茨城産C ひなたの粒 特売2", ["茨城産C", "ひなたの粒", "特売2"])
};

// 包装の種類の正式な名前（例：「簡易包装計算」）。
function packagingTitle(mode) { return mode.title ?? mode.tabLines.join(""); }

// 重さと列の対応を文章にする（例：「〜4.5kg→1番、4.5kg超〜10kg→2番、…」）。計算画面と一覧ページで使う。
function describePackagingRule(rules) {
  let previousMaxKg = 0;
  return rules.map(rule => {
    const range = previousMaxKg === 0 ? `〜${rule.maxKg}kg` : `${previousMaxKg}kg超〜${rule.maxKg}kg`;
    previousMaxKg = rule.maxKg;
    return `${range}→${rule.column}`;
  }).join("、");
}

// 送料無料の条件を文章にする。無料の条件がない包装の種類では空文字を返す。
function describeFreeShipping(mode) {
  if (mode.freeShippingRiceKg === undefined) return "";
  const notCounted = mode.sellsMangetsumochi ? "米粉・米ぬか・マンゲツモチ・書籍" : "米粉・米ぬか・書籍";
  return `お米（商品A〜F）の合計重量が${mode.freeShippingRiceKg}kg以上なら送料無料（${notCounted}は含まない）`;
}

// 金額を「3,496円」の形にする（整数用）。toLocaleString は初回に時間がかかるため、起動を速くするために使わない。
function formatYen(amount) { return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "円"; }

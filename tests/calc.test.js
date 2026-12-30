// 実行：node --test tests/calc.test.js
// shipping-fees.js と calc.js を、ブラウザと同じ順番で読み込んでテストする（画面は使わない）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = vm.createContext({});
for (const file of ["shipping-fees.js", "calc.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context, { filename: file });
}
const {
  calcInvoice, parseAmount, taxIncludedYen, getShippingColumn, lookupShippingFee, formatYen,
  describePackagingRule, describeFreeShipping, packagingTitle, unitPriceIn,
  packagingModes, shippingFees, prefectureGroups, products
} = vm.runInContext(`({
  calcInvoice, parseAmount, taxIncludedYen, getShippingColumn, lookupShippingFee, formatYen,
  describePackagingRule, describeFreeShipping, packagingTitle, unitPriceIn,
  packagingModes, shippingFees, prefectureGroups, products
})`, context);

// 注文を作る補助。商品A〜Fは [A, B, ...] の重さ(0.01kg単位)で渡す。
const order = (overrides = {}) => ({
  prefecture: "東京都", productCentiKg: [0, 0, 0, 0, 0, 0], riceFlourGrams: 0, riceBranGrams: 0, bookCount: 0, ...overrides
});

test("商品Aを1.75kg：税込額と送料の合計", () => {
  // 1850円/kg × 1.75kg = 3237.5円 → 8%加算 3496.5円 → 切り捨てて3496円
  const r = calcInvoice(order({ productCentiKg: [175, 0, 0, 0, 0, 0] }), "normal");
  assert.equal(r.productTotal, 3496);
  assert.equal(r.shippingLabel, "1番");
  assert.equal(r.shippingYen, shippingFees["東北・関東・信越・北陸・東海"]["1番"]);
  assert.equal(r.total, 3496 + 610);
});

test("商品ごとに税込額を切り捨ててから足す", () => {
  // 商品C 0.01kg = 6.97円 → 7.5276円 → 7円、商品D 0.01kg = 7.97円 → 8.6076円 → 8円
  const r = calcInvoice(order({ productCentiKg: [0, 0, 1, 1, 0, 0] }), "normal");
  assert.equal(r.productTotal, 7 + 8);
});

test("米粉・米ぬか・書籍の税込額（米粉と米ぬかは8%、書籍は10%）", () => {
  const r = calcInvoice(order({ riceFlourGrams: 300, riceBranGrams: 100, bookCount: 2 }), "normal");
  assert.equal(r.riceFlourTotal, Math.floor(270 * 1.08));   // 291
  assert.equal(r.riceBranTotal, 108);
  assert.equal(r.bookTotal, 3520);
});

test("書籍は合計重量に入らない", () => {
  const r = calcInvoice(order({ bookCount: 5 }), "normal");
  assert.equal(r.weightKg, 0);
  assert.equal(r.shippingLabel, "1番");
});

test("重量帯：普通計算は4.5kgまで1番、4.5kg超で2番", () => {
  const at = centiKg => calcInvoice(order({ productCentiKg: [centiKg, 0, 0, 0, 0, 0] }), "normal").shippingLabel;
  assert.equal(at(450), "1番");
  assert.equal(at(451), "2番");
});

test("重量帯：簡易包装計算は5kgまで1番", () => {
  const at = centiKg => calcInvoice(order({ productCentiKg: [centiKg, 0, 0, 0, 0, 0] }), "simple").shippingLabel;
  assert.equal(at(500), "1番");
  assert.equal(at(501), "2番");
});

test("期間限定版：お米3kg以上で送料無料。税込額は変わらない", () => {
  const under = calcInvoice(order({ productCentiKg: [299, 0, 0, 0, 0, 0] }), "limited");
  const exact = calcInvoice(order({ productCentiKg: [300, 0, 0, 0, 0, 0] }), "limited");
  assert.notEqual(under.shippingYen, 0);
  assert.equal(under.freeShipping.isFree, false);
  assert.equal(exact.shippingYen, 0);
  assert.equal(exact.shippingLabel, "送料無料");
  assert.equal(exact.total, exact.productTotal);
});

test("期間限定版：お米の重さは商品A〜Fの合計（複数商品の合算でも判定できる）", () => {
  const r = calcInvoice(order({ productCentiKg: [100, 100, 100, 0, 0, 0] }), "limited");
  assert.equal(r.shippingYen, 0);
});

test("期間限定版：米粉・米ぬか・書籍はお米の3kgに数えない", () => {
  const r = calcInvoice(order({ productCentiKg: [100, 0, 0, 0, 0, 0], riceFlourGrams: 5000, riceBranGrams: 5000, bookCount: 10 }), "limited");
  assert.equal(r.freeShipping.isFree, false);
  assert.notEqual(r.shippingYen, 0);
});

test("普通計算・簡易包装計算には送料無料がない", () => {
  assert.equal(calcInvoice(order({ productCentiKg: [1000, 0, 0, 0, 0, 0] }), "normal").freeShipping, null);
  assert.notEqual(calcInvoice(order({ productCentiKg: [1000, 0, 0, 0, 0, 0] }), "simple").shippingYen, 0);
});

test("送料表：すべての都道府県が送料グループを持ち、すべての包装の列が表にある", () => {
  assert.equal(Object.keys(prefectureGroups).length, 47);
  for (const group of Object.values(prefectureGroups)) assert.ok(shippingFees[group], group);
  for (const mode of Object.values(packagingModes)) {
    for (const group of Object.keys(shippingFees)) {
      for (const rule of mode.rules) assert.equal(typeof shippingFees[group][rule.column], "number");
    }
  }
});

test("エラー：数量なし・都道府県なし・重すぎる・書籍が多すぎる", () => {
  assert.throws(() => calcInvoice(order(), "normal"), /商品の数量を入力してください/);
  assert.throws(() => calcInvoice(order({ prefecture: "", bookCount: 1 }), "normal"), /配送先都道府県を選んでください/);
  assert.throws(() => calcInvoice(order({ productCentiKg: [2401, 0, 0, 0, 0, 0] }), "normal"), /24kgを超えています/);
  assert.throws(() => calcInvoice(order({ bookCount: 1000 }), "normal"), /999個まで/);
  assert.doesNotThrow(() => calcInvoice(order({ productCentiKg: [2400, 0, 0, 0, 0, 0] }), "normal"));
});

test("入力の読み取り：空欄は0、小数の桁数、マイナス、全角などはエラー", () => {
  assert.equal(parseAmount("", "x", 2), 0);
  assert.equal(parseAmount(" 1.25 ", "x", 2), 125);
  assert.equal(parseAmount("0.07", "x", 2), 7);       // 0.07*100 の誤差が出ても整数に丸める
  assert.equal(parseAmount("12", "x", 0), 12);
  assert.throws(() => parseAmount("1.234", "x", 2), /小数第2位まで/);
  assert.throws(() => parseAmount("1.5", "x", 0), /整数/);
  assert.throws(() => parseAmount("-1", "x", 0), /0以上/);
  for (const bad of [".5", "1e3", "abc", "１２"]) assert.throws(() => parseAmount(bad, "x", 2), /半角数字/);
});

test("拡張性：包装の種類を設定に1つ足すだけで、計算に使える", () => {
  packagingModes.testMode = { shortName: "テスト", tabLines: ["テスト"], rules: packagingModes.normal.rules, freeShippingRiceKg: 1 };
  try {
    const r = calcInvoice(order({ productCentiKg: [100, 0, 0, 0, 0, 0] }), "testMode");
    assert.equal(r.shippingYen, 0);
  } finally {
    delete packagingModes.testMode;
  }
});

// ===== 部品ごとのテスト =====

test("formatYen：3桁区切りと「円」。Intl（toLocaleString）と同じ結果で、より軽い", () => {
  for (const n of [0, 7, 999, 1000, 3496, 12345, 1234567]) {
    assert.equal(formatYen(n), n.toLocaleString("ja-JP") + "円");
  }
});

test("taxIncludedYen：税込額は1円未満を切り捨てる（8%と10%）", () => {
  assert.equal(taxIncludedYen({ price: 270, quantity: 300, perUnit: 300, taxPercent: 8 }), 291);
  assert.equal(taxIncludedYen({ price: 1600, quantity: 1, perUnit: 1, taxPercent: 10 }), 1760);
  assert.equal(taxIncludedYen({ price: 865, quantity: 1, perUnit: 100, taxPercent: 8 }), 9); // 9.342円
  assert.equal(taxIncludedYen({ price: 100, quantity: 0, perUnit: 1, taxPercent: 8 }), 0);
});

test("getShippingColumn：境界の重さ（普通計算）", () => {
  const normal = packagingModes.normal;
  assert.equal(getShippingColumn(0, normal), "1番");
  assert.equal(getShippingColumn(4.5, normal), "1番");
  assert.equal(getShippingColumn(4.51, normal), "2番");
  assert.equal(getShippingColumn(10, normal), "2番");
  assert.equal(getShippingColumn(20, normal), "3番");
  assert.equal(getShippingColumn(24, normal), "4番");
  assert.throws(() => getShippingColumn(24.01, normal), /24kgを超えています/);
});

test("getShippingColumn：簡易包装は4番を使わない", () => {
  assert.equal(getShippingColumn(14, packagingModes.simple), "2番");
  assert.equal(getShippingColumn(24, packagingModes.simple), "3番");
});

test("lookupShippingFee：グループの送料表と同じ金額を返す。沖縄は専用の行", () => {
  // vm（別の実行環境）で作られたオブジェクトなので、文字にして比べる
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(lookupShippingFee("沖縄県", 1, packagingModes.normal)), { fee: 1056, column: "1番" });
  assert.deepEqual(plain(lookupShippingFee("埼玉県", 5, packagingModes.normal)), { fee: 797, column: "2番" });
  assert.throws(() => lookupShippingFee("", 1, packagingModes.normal), /都道府県を選んで/);
  assert.throws(() => lookupShippingFee("火星", 1, packagingModes.normal), /設定されていない/);
});

test("全都道府県×全包装×全重量帯で、送料が計算できる", () => {
  for (const prefecture of Object.keys(prefectureGroups)) {
    for (const mode of Object.values(packagingModes)) {
      for (const rule of mode.rules) {
        const { fee } = lookupShippingFee(prefecture, rule.maxKg, mode);
        assert.ok(fee > 0, `${prefecture} ${rule.maxKg}kg`);
      }
    }
  }
});

test("説明文：重さと列の対応、送料無料の条件、包装の正式名", () => {
  assert.equal(describePackagingRule(packagingModes.simple.rules), "〜5kg→1番、5kg超〜14kg→2番、14kg超〜24kg→3番");
  assert.match(describeFreeShipping(packagingModes.limited), /3kg以上なら送料無料/);
  assert.equal(describeFreeShipping(packagingModes.normal), "");
  assert.equal(packagingTitle(packagingModes.simple), "簡易包装計算");
});

test("商品A〜Fの合計：6品それぞれの単価で計算される", () => {
  // 各商品を1kgずつ → 税込額を商品ごとに切り捨てて足す
  const r = calcInvoice(order({ productCentiKg: [100, 100, 100, 100, 100, 100] }), "normal");
  const expected = products.reduce((sum, p) => sum + Math.floor(p.unitPrice * 1.08), 0);
  assert.equal(r.productTotal, expected);
  assert.equal(r.weightKg, 6);
});

// ===== 特売3モード =====
// 特売の商品だけ単価が変わり、お米3kg以上で送料無料。端数処理は既存と同じ（商品ごとに税込額を切り捨て）。
test("特売：にじのきらめき 5kg → 597×5=2,985円 → ×1.08=3,223.8円 → 切り捨て3,223円、送料無料", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 500, 0] }), "nijinokirameki");
  assert.equal(r.productTotal, 3223);
  assert.equal(r.shippingYen, 0);
  assert.equal(r.shippingLabel, "送料無料");
  assert.equal(r.total, 3223);
});

test("特売1：ひなたの粒 3kg → 697×3=2,091円 → ×1.08=2,258.28円 → 2,258円、送料無料", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 0, 0] }), "hinatanotsubu1");
  assert.equal(r.productTotal, 2258);
  assert.equal(r.shippingYen, 0);
  assert.equal(r.total, 2258);
});

test("特売2：ひなたの粒 3kg → 697×3=2,091円 → ×1.08=2,258.28円 → 2,258円、送料無料", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 0, 0] }), "hinatanotsubu2");
  assert.equal(r.productTotal, 2258);
  assert.equal(r.shippingYen, 0);
});

test("特売2：ひなたの粒 2kg は送料無料にならず、通常の送料（東京・1番）がかかる", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 200, 0, 0, 0] }), "hinatanotsubu2");
  assert.equal(r.freeShipping.isFree, false);
  assert.equal(r.shippingLabel, "1番");
  assert.equal(r.shippingYen, 610);
  assert.equal(r.productTotal, Math.floor(697 * 2 * 1.08)); // 1,505.52 → 1,505
  assert.equal(r.total, 1505 + 610);
});

test("特売：特売の商品以外は通常単価、送料無料の判定はお米(A〜F)の合計3kg（既存ルール）", () => {
  // 特売1：商品C 1kg(697円)＋商品A 2kg(1850円)。Cだけ特売価格。合計3kgで送料無料。
  const r = calcInvoice(order({ productCentiKg: [200, 0, 100, 0, 0, 0] }), "hinatanotsubu1");
  assert.equal(r.productTotal, Math.floor(1850 * 200 * 108 / 10000) + Math.floor(697 * 100 * 108 / 10000));
  assert.equal(r.shippingYen, 0);
  // 米粉・書籍は3kgに数えない
  const flour = calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 100, 0], riceFlourGrams: 5000, bookCount: 3 }), "nijinokirameki");
  assert.equal(flour.freeShipping.isFree, false);
  assert.notEqual(flour.shippingYen, 0);
});

test("特売でも既存の3モードの商品C・商品Eの単価は変わらない", () => {
  const c = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 300, 0] }), "limited");
  assert.equal(c.productTotal, Math.floor(697 * 300 * 108 / 10000) + Math.floor(697 * 300 * 108 / 10000));
  assert.equal(products.find(p => p.id === "c").unitPrice, 697);
  assert.equal(products.find(p => p.id === "e").unitPrice, 697);
});

test("特売：モードの表示名が指定どおり（正式名・結果横の名前）で、既存3モードの名前は変わらない", () => {
  assert.equal(packagingTitle(packagingModes.nijinokirameki), "埼玉産E にじのきらめき 特売");
  assert.equal(packagingTitle(packagingModes.hinatanotsubu1), "茨城産C ひなたの粒 特売1");
  assert.equal(packagingTitle(packagingModes.hinatanotsubu2), "茨城産C ひなたの粒 特売2");
  assert.equal(packagingModes.hinatanotsubu2.shortName, "茨城産C ひなたの粒 特売2");
  assert.deepEqual(["normal", "simple", "limited"].map(id => packagingTitle(packagingModes[id])), ["普通計算", "簡易包装計算", "期間限定版"]);
});

test("特売の設定の整合性：対象商品が実在し、特売単価は通常以下（Cは2026-12-30から通常も697円で同額）、送料無料は3kg", () => {
  for (const id of ["nijinokirameki", "hinatanotsubu1", "hinatanotsubu2"]) {
    const mode = packagingModes[id];
    assert.equal(mode.freeShippingRiceKg, 3);
    for (const [productId, price] of Object.entries(mode.priceOverrides)) {
      const product = products.find(p => p.id === productId);
      assert.ok(product, `${id}: 商品 ${productId} がない`);
      assert.ok(price <= product.unitPrice, `${id}: ${productId}の特売単価が通常より高い`);
    }
  }
});

test("特売：3kgちょうどで無料、2.99kgでは有料（境界）", () => {
  const at = centiKg => calcInvoice(order({ productCentiKg: [0, 0, 0, 0, centiKg, 0] }), "nijinokirameki");
  assert.equal(at(299).shippingYen, 610);
  assert.equal(at(300).shippingYen, 0);
});

test("特売：4kgでも特売以外の注文（書籍のみ）は通常の送料、特売でも24kg超はエラー", () => {
  assert.equal(calcInvoice(order({ bookCount: 1 }), "hinatanotsubu1").shippingYen, 610);
  assert.throws(() => calcInvoice(order({ productCentiKg: [0, 0, 2401, 0, 0, 0] }), "hinatanotsubu1"), /24kgを超えています/);
});

// ===== 特売1・特売2でも、埼玉産E（にじのきらめき）は597円/kg =====
test("特売の単価の構成：特売＝E597円のみ／特売1＝E597円・C697円／特売2＝E597円・C697円・F1,250円", () => {
  const prices = id => JSON.parse(JSON.stringify(packagingModes[id].priceOverrides));
  assert.deepEqual(prices("nijinokirameki"), { e: 597 });
  assert.deepEqual(prices("hinatanotsubu1"), { e: 597, c: 697 });
  assert.deepEqual(prices("hinatanotsubu2"), { e: 597, c: 697, f: 1250 });
});

test("特売1：E 3kg＋C 3kg → 1,791＋2,091＝3,882円 → ×1.08（商品ごとに切り捨て 1,934＋2,258）＝4,192円、送料無料", () => {
  // 商品ごとに税込額を切り捨てる既存ルール：E 1,934.28→1,934、C 2,258.28→2,258。
  // （合計3,882円×1.08＝4,192.56円は、合計してから切り捨てた場合の参考値）
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 300, 0] }), "hinatanotsubu1");
  assert.equal(r.productTotal, 1934 + 2258);
  assert.equal(r.shippingYen, 0);
  assert.equal(r.total, 4192);
});

test("特売2：E 3kg＋C 3kg → 1,791＋2,091＝3,882円 → ×1.08（商品ごとに切り捨て 1,934＋2,258）＝4,192円、送料無料", () => {
  // E 1,934.28→1,934、C 2,258.28→2,258。参考：合計3,882円×1.08＝4,192.56円。
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 300, 0] }), "hinatanotsubu2");
  assert.equal(r.productTotal, 1934 + 2258);
  assert.equal(r.shippingYen, 0);
  assert.equal(r.total, 4192);
});

test("特売（4つ目）：C 3kgのみは通常価格697円/kg → 2,091円 → 2,258.28円 → 2,258円", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 0, 0] }), "nijinokirameki");
  assert.equal(r.productTotal, 2258);
  assert.equal(r.shippingYen, 0);   // お米3kgなので送料無料
});

test("特売1：C 2kgのみ → 697×2＝1,394円 → 1,505.52円 → 1,505円。お米2kgなので送料無料にならない", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 200, 0, 0, 0] }), "hinatanotsubu1");
  assert.equal(r.productTotal, 1505);
  assert.equal(r.freeShipping.isFree, false);
  assert.equal(r.shippingYen, 610);
  assert.equal(r.total, 1505 + 610);
});

test("特売1・特売2：E 5kgも597円/kg（3,223円）。E1.5kg＋C1.5kgの合計3kgで送料無料", () => {
  for (const id of ["hinatanotsubu1", "hinatanotsubu2"]) {
    assert.equal(calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 500, 0] }), id).productTotal, 3223);
    assert.equal(calcInvoice(order({ productCentiKg: [0, 0, 150, 0, 150, 0] }), id).shippingYen, 0);
  }
});

test("既存の3モードのEは通常価格697円/kgのまま（特売の597円が漏れていない）", () => {
  for (const id of ["normal", "simple", "limited"]) {
    assert.equal(calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 300, 0] }), id).productTotal, Math.floor(697 * 300 * 108 / 10000));
  }
});

// ===== 2026-12-30 の変更：商品Cの通常価格を865円 → 697円（全タブで697円） =====
test("全タブで商品Cは697円/kg：C 1kg → 697×1.08＝752.76円 → 752円", () => {
  for (const id of Object.keys(packagingModes)) {
    assert.equal(unitPriceIn(packagingModes[id], products.find(p => p.id === "c")), 697, id);
    assert.equal(calcInvoice(order({ productCentiKg: [0, 0, 100, 0, 0, 0] }), id).productTotal, 752, id);
  }
});

// ===== 2026-12-25 の変更：特売1のC＝697円、特売2のC＝697円・F（もち米）＝1,250円 =====
test("特売1：C 3kg → 697×3＝2,091円 → ×1.08＝2,258.28円 → 2,258円、送料無料", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 0, 0] }), "hinatanotsubu1");
  assert.equal(r.productTotal, 2258);
  assert.equal(r.shippingYen, 0);
});

test("特売2：C 3kg＋F 1kg → C 2,091円→2,258円、F 1,250円→1,350円、合計3,608円。お米4kgで送料無料", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 300, 0, 0, 100] }), "hinatanotsubu2");
  assert.equal(r.productTotal, 2258 + 1350);
  assert.equal(r.freeShipping.isFree, true);
  assert.equal(r.shippingYen, 0);
  assert.equal(r.total, 3608);
});

test("特売2：F 1kgのみ → 1,250円 → ×1.08＝1,350円。お米1kgなので送料無料にならず、通常の送料610円（合計1,960円）", () => {
  const r = calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 0, 100] }), "hinatanotsubu2");
  assert.equal(r.productTotal, 1350);
  assert.equal(r.freeShipping.isFree, false);
  assert.equal(r.shippingYen, 610);
  assert.equal(r.total, 1960);
});

test("Fの特売は特売2だけ：特売・特売1と既存3モードのFは通常価格1,450円/kgのまま。Fの特売は通常より安い", () => {
  const f1kg = id => calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 0, 100] }), id).productTotal;
  for (const id of ["normal", "simple", "limited", "nijinokirameki", "hinatanotsubu1"]) assert.equal(f1kg(id), 1566, id); // 1,450×1.08
  assert.equal(f1kg("hinatanotsubu2"), 1350);
  assert.equal(products.find(p => p.id === "f").unitPrice, 1450);
});

test("マンゲツモチ：500gあたり1,300円・税8%。500g＝1,404円、1kg＝2,808円、750g＝2,106円、1g単位で比例・切り捨て", () => {
  const mochi = grams => calcInvoice(order({ mangetsumochiGrams: grams }), "nijinokirameki").mangetsumochiTotal;
  assert.equal(mochi(500), 1404);    // 1,300 × 1.08
  assert.equal(mochi(1000), 2808);   // 2,600 × 1.08
  assert.equal(mochi(750), 2106);    // 1,950 × 1.08 ＝ 2,106
  assert.equal(mochi(1), 2);         // 2.6円 × 1.08 ＝ 2.808円 → 2円
  assert.equal(mochi(333), 935);     // 865.8円 × 1.08 ＝ 935.064円 → 935円
});

test("マンゲツモチ：合計重量と送料に入る。送料無料のお米3kgには数えない。合計に足される", () => {
  const only = calcInvoice(order({ mangetsumochiGrams: 3000 }), "nijinokirameki");
  assert.equal(only.weightKg, 3);
  assert.equal(only.freeShipping.isFree, false);
  assert.equal(only.shippingYen, 610);
  assert.equal(only.total, 8424 + 610);
  const withRice = calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 300, 0], mangetsumochiGrams: 2000 }), "nijinokirameki");
  assert.equal(withRice.weightKg, 5);
  assert.equal(withRice.shippingYen, 0);
  assert.equal(withRice.productTotal, 1934);
  assert.equal(withRice.mangetsumochiTotal, 5616);
  assert.equal(withRice.total, 1934 + 5616);
  // 重さの上限24kgにも数える
  assert.throws(() => calcInvoice(order({ productCentiKg: [0, 0, 0, 0, 2400, 0], mangetsumochiGrams: 1 }), "nijinokirameki"), /24kgを超えて/);
});

test("マンゲツモチ：売っているのは にじのきらめき特売のタブだけ。他のタブで重さを渡すとエラー、省略なら0円", () => {
  const selling = Object.keys(packagingModes).filter(id => packagingModes[id].sellsMangetsumochi);
  assert.deepEqual([...selling], ["nijinokirameki"]);
  for (const id of ["normal", "simple", "limited", "hinatanotsubu1", "hinatanotsubu2"]) {
    assert.throws(() => calcInvoice(order({ mangetsumochiGrams: 500 }), id), /マンゲツモチは/);
    assert.equal(calcInvoice(order({ productCentiKg: [100, 0, 0, 0, 0, 0] }), id).mangetsumochiTotal, 0);
  }
  assert.match(describeFreeShipping(packagingModes.nijinokirameki), /米粉・米ぬか・マンゲツモチ・書籍は含まない/);
  assert.match(describeFreeShipping(packagingModes.limited), /米粉・米ぬか・書籍は含まない/);
});

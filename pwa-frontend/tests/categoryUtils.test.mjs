import { describe, it } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import {
  normalizeCategory,
  normalizeSubcategory,
  formatCategoryWithSubcategory,
  FIXED_CATEGORY_EMOJIS,
} from "../src/utils/categoryUtils.js";
import { initEmojiCategoryManager } from "../src/modules/EmojiCategoryManager.js";

describe("Category Utils Normalization", () => {
  it("should map legacy categories with different emojis to fixed emoji", () => {
    const res1 = normalizeCategory("Comida 🍔");
    assert.strictEqual(res1.name, "Comida");
    assert.strictEqual(res1.emoji, "🍕");
    assert.strictEqual(res1.full, "🍕 Comida");

    const res2 = normalizeCategory("🍕 Comida");
    assert.strictEqual(res2.name, "Comida");
    assert.strictEqual(res2.emoji, "🍕");
    assert.strictEqual(res2.full, "🍕 Comida");

    const res3 = normalizeCategory("Comida");
    assert.strictEqual(res3.name, "Comida");
    assert.strictEqual(res3.emoji, "🍕");
    assert.strictEqual(res3.full, "🍕 Comida");
  });

  it("should correctly handle 'Bem estar/Casa' with 🆙 symbol and leading emojis", () => {
    const inputs = [
      "Bem estar/Casa",
      "🆙 Bem estar/Casa",
      "Bem estar/Casa 🆙",
      "🏷️ 🆙 Bem estar/Casa",
      "🏷️ Bem estar/Casa"
    ];

    inputs.forEach(input => {
      const res = normalizeCategory(input);
      assert.strictEqual(res.name, "Bem estar/Casa");
      assert.strictEqual(res.emoji, "🆙");
      assert.strictEqual(res.full, "🆙 Bem estar/Casa");
    });
  });

  it("should normalize all 17 fixed categories correctly and preserve digits like 13º", () => {
    const testCases = [
      { input: "Aleatoriedades", expectedEmoji: "🪤" },
      { input: "Assinaturas", expectedEmoji: "🎞️" },
      { input: "Bem estar/Casa", expectedEmoji: "🆙" },
      { input: "Benefícios, Bônus e 13º", expectedEmoji: "💎" },
      { input: "Carro", expectedEmoji: "🚗" },
      { input: "Comida", expectedEmoji: "🍕" },
      { input: "Contas de casa", expectedEmoji: "🏠" },
      { input: "Eletrônicos", expectedEmoji: "💻" },
      { input: "Emergência", expectedEmoji: "🚨" },
      { input: "Estudos", expectedEmoji: "📝" },
      { input: "Farmácia", expectedEmoji: "💊" },
      { input: "Mercado", expectedEmoji: "🛒" },
      { input: "Médico", expectedEmoji: "🩺" },
      { input: "Peçanha", expectedEmoji: "🐶" },
      { input: "Pix e Transferências", expectedEmoji: "📫" },
      { input: "Presente", expectedEmoji: "🎁" },
      { input: "Salário", expectedEmoji: "💰" },
    ];

    testCases.forEach(({ input, expectedEmoji }) => {
      const res = normalizeCategory(input);
      assert.strictEqual(res.name, input);
      assert.strictEqual(res.emoji, expectedEmoji);
      assert.strictEqual(res.full, `${expectedEmoji} ${input}`);

      const resWithPrefix = normalizeCategory(`${expectedEmoji} ${input}`);
      assert.strictEqual(resWithPrefix.name, input);
      assert.strictEqual(resWithPrefix.emoji, expectedEmoji);
      assert.strictEqual(resWithPrefix.full, `${expectedEmoji} ${input}`);
    });
  });

  it("should expose 💎 and 📫 emojis and new categories in index.html and EmojiCategoryManager", () => {
    const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const dom = new JSDOM(html, { url: "https://example.test/" });
    const prevDoc = globalThis.document;
    globalThis.document = dom.window.document;

    try {
      const catSelect = dom.window.document.getElementById("tx-category");
      const optionValues = Array.from(catSelect.options).map((o) => o.value);
      assert.ok(optionValues.includes("Benefícios, Bônus e 13º"));
      assert.ok(optionValues.includes("Pix e Transferências"));

      initEmojiCategoryManager({
        elements: {
          emojiBtn: dom.window.document.getElementById("tx-emoji-btn"),
          emojiDisplay: dom.window.document.getElementById("tx-emoji-display"),
          emojiPicker: dom.window.document.getElementById("emoji-picker"),
          emojiList: dom.window.document.getElementById("emoji-list"),
          categorySelect: catSelect,
          customCategoryContainer: dom.window.document.getElementById("tx-custom-category-container"),
          customCategoryInput: dom.window.document.getElementById("tx-custom-category"),
          subcategorySelect: dom.window.document.getElementById("tx-subcategory"),
          customSubcategoryContainer: dom.window.document.getElementById("tx-custom-subcategory-container"),
          customSubcategoryInput: dom.window.document.getElementById("tx-custom-subcategory"),
          addSubcategoryBtn: dom.window.document.getElementById("tx-add-subcategory-btn"),
          quickNewSubcategoryBtn: dom.window.document.getElementById("tx-quick-new-subcategory-btn"),
          deleteSubcategoryBtn: dom.window.document.getElementById("tx-delete-subcategory-btn"),
          savingsIconInput: dom.window.document.getElementById("savings-icon"),
          savingsEmojiPicker: dom.window.document.getElementById("savings-emoji-picker"),
          savingsEmojiList: dom.window.document.getElementById("savings-emoji-list"),
        },
        subcategoryService: { getSubcategoriesForCategory: () => [] },
        showNotification: () => {},
      });

      const emojis = Array.from(dom.window.document.querySelectorAll("#emoji-list button")).map((b) => b.textContent);
      assert.ok(emojis.includes("💎"), "emoji picker should include 💎");
      assert.ok(emojis.includes("📫"), "emoji picker should include 📫");
    } finally {
      globalThis.document = prevDoc;
      dom.window.close();
    }
  });

  it("should map English/legacy aliases correctly", () => {
    assert.strictEqual(normalizeCategory("Food").name, "Comida");
    assert.strictEqual(normalizeCategory("Salary").name, "Salário");
    assert.strictEqual(normalizeCategory("Home").name, "Contas de casa");
    assert.strictEqual(normalizeCategory("Transport").name, "Carro");
    assert.strictEqual(normalizeCategory("General").name, "Geral");
    assert.strictEqual(normalizeCategory("Streaming").name, "Assinaturas");
    assert.strictEqual(normalizeCategory("🎞️ Streaming").full, "🎞️ Assinaturas");
  });

  it("should preserve custom emoji for unknown category", () => {
    const res = normalizeCategory("Viagem ✈️");
    assert.strictEqual(res.name, "Viagem");
    assert.strictEqual(res.emoji, "✈️");
    assert.strictEqual(res.full, "✈️ Viagem");
  });

  it("should normalize subcategory strings and return null for empty inputs", () => {
    assert.strictEqual(normalizeSubcategory("  Delivery   Noturno  "), "Delivery Noturno");
    assert.strictEqual(normalizeSubcategory("   "), null);
    assert.strictEqual(normalizeSubcategory(""), null);
    assert.strictEqual(normalizeSubcategory(null), null);
    assert.strictEqual(normalizeSubcategory(undefined), null);
  });

  it("should format category with optional subcategory", () => {
    const withSub = formatCategoryWithSubcategory("🍕 Comida", "  Delivery ");
    assert.strictEqual(withSub.name, "Comida");
    assert.strictEqual(withSub.emoji, "🍕");
    assert.strictEqual(withSub.subcategory, "Delivery");
    assert.strictEqual(withSub.displayLabel, "Comida › Delivery");

    const withoutSub = formatCategoryWithSubcategory("🚗 Carro", "");
    assert.strictEqual(withoutSub.subcategory, null);
    assert.strictEqual(withoutSub.displayLabel, "Carro");
  });
});

#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = __dirname;
const data = JSON.parse(fs.readFileSync(path.join(root, "products.json"), "utf8"));
const meta = data.meta;
const products = data.products;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugify(id) {
  return String(id)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function jpegSize(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buffer.length) {
    if (buffer[i] !== 0xff) return null;
    const marker = buffer[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9) break;
    const length = buffer.readUInt16BE(i + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        height: buffer.readUInt16BE(i + 5),
        width: buffer.readUInt16BE(i + 7),
      };
    }
    i += 2 + length;
  }
  return null;
}

function imageInfo(rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) fail("Falta la imagen " + rel);
  const size = jpegSize(fs.readFileSync(file));
  if (!size) fail("No se pudo leer el tamaño de " + rel);
  return size;
}

const siteUrl = String(process.env.SITE_URL || "").replace(/\/$/, "");
function publicUrl(rel) {
  if (!siteUrl) return rel;
  return siteUrl + "/" + String(rel).replace(/^\//, "");
}

function orderUrl(number, code) {
  const message = meta.order_message_template.replaceAll("<CODE>", code);
  return "https://wa.me/" + number + "?text=" + encodeURIComponent(message);
}

const knownSections = new Set(meta.sections.map((section) => section.id));
for (const product of products) {
  if (!product.code || !product.name || !product.price_label || !product.images || !product.images[0]) {
    fail("Producto incompleto: " + (product.code || "(sin código)"));
  }
  if (!knownSections.has(product.section)) fail(product.code + " está en una sección que no existe: " + product.section);
  const expected = orderUrl(meta.whatsapp.primary.number, product.code);
  const expectedAlt = orderUrl(meta.whatsapp.secondary.number, product.code);
  if (product.whatsapp_order_url !== expected) {
    fail(product.code + " whatsapp_order_url no coincide con la plantilla");
  }
  if (product.whatsapp_order_url_alt !== expectedAlt) {
    fail(product.code + " whatsapp_order_url_alt no coincide con la plantilla");
  }
  imageInfo(product.images[0]);
}

const groups = meta.sections.map((section) => {
  const items = products.filter((product) => product.section === section.id);
  if (items.length !== section.products) {
    fail(
      section.id +
        ": meta.sections dice " +
        section.products +
        " productos y la lista tiene " +
        items.length +
        ". Actualizá el JSON para que coincidan."
    );
  }
  return { ...section, slug: slugify(section.id), items };
});

if (products.length !== meta.product_count) {
  fail("meta.product_count es " + meta.product_count + " y hay " + products.length + " productos");
}

const cover = imageInfo(meta.cover_image);
imageInfo(meta.logo_image);

function linkify(text) {
  const entries = [meta.whatsapp.primary, meta.whatsapp.secondary];
  let html = "";
  let index = 0;
  const source = String(text);
  while (index < source.length) {
    let best = null;
    let bestAt = -1;
    for (const entry of entries) {
      const at = source.indexOf(entry.display, index);
      if (at !== -1 && (bestAt === -1 || at < bestAt)) {
        best = entry;
        bestAt = at;
      }
    }
    if (!best) {
      html += esc(source.slice(index));
      break;
    }
    html += esc(source.slice(index, bestAt));
    html += '<a class="phone" href="' + esc(best.url) + '">' + esc(best.display) + "</a>";
    index = bestAt + best.display.length;
  }
  return html;
}

const chatIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M5 4.8A2.8 2.8 0 0 1 7.8 2h8.4A2.8 2.8 0 0 1 19 4.8v7.2a2.8 2.8 0 0 1-2.8 2.8H9.2L5.4 18.2c-.5.4-1.2 0-1.2-.6V4.8z"/></svg>';

function photoAlt(product) {
  const parts = [product.name];
  if (product.brand) parts.push(product.brand);
  parts.push("código " + product.code);
  return parts.join(", ");
}

function renderStock(product) {
  if (product.units_available == null || !product.units_meaning) return "";
  if (product.status !== "partial" && !(product.units_available > 1)) return "";
  const cls = product.status === "partial" ? "stock partial" : "stock";
  return '<p class="' + cls + '">' + esc(product.units_available) + " " + esc(product.units_meaning) + "</p>";
}

function renderOffer(product) {
  const pieces = Array.isArray(product.pieces) ? product.pieces : [];
  const combo = product.combo;
  if (!combo && pieces.length === 0) return "";

  const titles = [];
  if (product.pieces_title) titles.push(product.pieces_title);
  if (combo && combo.title && combo.title !== product.pieces_title) titles.push(combo.title);

  let html = '<div class="offer">';
  for (const title of titles) html += '<p class="offer-title">' + esc(title) + "</p>";

  const showComboPrice = Boolean(combo && combo.price_label && (!product.is_combo || combo.price !== product.price));
  if (showComboPrice) {
    html += '<p class="combo-line"><span class="code">' + esc(combo.code) + "</span> " + esc(combo.label) + "</p>";
    html += '<p class="combo-price">' + esc(combo.price_label) + "</p>";
  }

  if (pieces.length) {
    html += '<ul class="chips">';
    for (const piece of pieces) {
      html += '<li class="chip">';
      html += '<span class="chip-code">' + esc(piece.code) + "</span>";
      html += '<span class="chip-main">' + esc(piece.label) + " · " + esc(piece.price_label) + "</span>";
      if (product.status === "partial" && Number.isFinite(piece.available)) {
        const word = piece.available === 1 ? "disponible" : "disponibles";
        html += '<span class="chip-left">' + esc(piece.available) + " " + word + "</span>";
      }
      html += "</li>";
    }
    html += "</ul>";
  }

  if (combo && combo.savings_text) html += '<p class="savings">' + esc(combo.savings_text) + "</p>";
  html += "</div>";
  return html;
}

function renderCard(product) {
  const src = product.images[0];
  const size = imageInfo(src);
  const alt = photoAlt(product);
  const eager = false;
  let html = '<article class="card" id="p-' + esc(product.code) + '" data-code="' + esc(product.code) + '">';
  html += '<a class="photo" href="' + esc(src) + '">';
  html += '<span class="vh">Ampliar foto: </span>';
  html +=
    '<img src="' +
    esc(src) +
    '" alt="' +
    esc(alt) +
    '" width="' +
    size.width +
    '" height="' +
    size.height +
    '" loading="' +
    (eager ? "eager" : "lazy") +
    '" decoding="async">';
  html += "</a>";
  html += '<div class="card-body">';
  html += '<p class="meta-row"><span class="code">' + esc(product.code) + "</span>";
  if (product.brand) html += '<span class="brand-name">' + esc(product.brand) + "</span>";
  html += "</p>";
  html += "<h3 class=\"name\">" + esc(product.name) + "</h3>";
  if (product.description) html += '<p class="desc">' + esc(product.description) + "</p>";
  html += '<p class="price">' + esc(product.price_label) + "</p>";
  html += renderStock(product);
  html += renderOffer(product);
  html +=
    '<a class="wa" href="' +
    esc(product.whatsapp_order_url) +
    '">' +
    chatIcon +
    "<span>Pedir por WhatsApp</span></a>";
  html += "</div></article>";
  return html;
}

function renderIndex() {
  let html = '<section class="index" id="indice" data-watch="inicio">';
  html += '<h2>Índice <span class="h-count">' + esc(meta.product_count) + "</span></h2>";
  for (const group of groups) {
    html += '<h3 class="idx-sec"><a href="#' + group.slug + '">' + esc(group.title) + "</a></h3>";
    html += '<div class="idx-list">';
    for (const product of group.items) {
      const label = product.list_name || product.name;
      html += '<a class="idx" href="#p-' + esc(product.code) + '">';
      html += '<span class="idx-code">' + esc(product.code) + "</span>";
      html += '<span class="idx-name">' + esc(label) + "</span>";
      html += '<span class="idx-price">' + esc(product.price_label) + "</span>";
      html += "</a>";
    }
    html += "</div>";
  }
  html += "</section>";
  return html;
}

function renderSections() {
  let html = '<p class="hint">Tocá la foto para verla completa.</p>';
  for (const group of groups) {
    html += '<section class="catalog-sec" id="' + group.slug + '" data-watch="' + group.slug + '">';
    html += "<h2>" + esc(group.title) + ' <span class="h-count">' + esc(group.items.length) + "</span></h2>";
    for (const product of group.items) html += renderCard(product);
    html += "</section>";
  }
  return html;
}

function renderSectionButtons() {
  let html = '<nav class="sec-grid" aria-label="Ir a una sección">';
  for (const group of groups) {
    html += '<a class="sec-btn" href="#' + group.slug + '">';
    html += '<span class="sec-id">' + esc(group.id) + "</span>";
    if (group.title !== group.id) html += '<span class="sec-title">' + esc(group.title) + "</span>";
    html += '<span class="sec-count">' + esc(group.items.length) + '<span class="vh"> productos</span></span>';
    html += "</a>";
  }
  html += "</nav>";
  html += '<p class="how-jump"><a href="#como-pedir">' + esc(meta.how_to_order_and_pay.title) + "</a></p>";
  return html;
}

function renderFooter() {
  const how = meta.how_to_order_and_pay;
  const bank = how.bank_block;
  let html = '<footer class="closing" id="como-pedir">';
  html += "<h2>" + esc(how.title) + "</h2>";
  html += '<p class="lede">' + esc(how.subtitle) + "</p>";
  html += '<ol class="steps">';
  for (const step of how.steps) {
    html += "<li><span class=\"step-num\">" + esc(step.step) + "</span><div>";
    html += "<h3>" + esc(step.title) + "</h3>";
    html += "<p>" + linkify(step.text) + "</p>";
    html += "</div></li>";
  }
  html += "</ol>";
  html += '<div class="bank">';
  html += '<p class="bank-name">' + esc(bank.bank) + "</p>";
  html += "<p><span class=\"lbl\">" + esc(bank.lempiras_label) + "</span><strong>" + esc(bank.lempiras) + "</strong></p>";
  html += "<p><span class=\"lbl\">" + esc(bank.dollars_label) + "</span><strong>" + esc(bank.dollars) + "</strong></p>";
  html += "<p><span class=\"lbl\">" + esc(bank.holder_label) + '</span><strong class="holder">' + esc(bank.holder) + "</strong></p>";
  html += "</div>";
  html += '<p class="note">' + esc(how.note) + "</p>";
  html += '<p class="closing-line">' + esc(how.closing_line) + "</p>";
  html += '<div class="wa-stack">';
  html += '<a class="wa" href="' + esc(meta.whatsapp.primary.url) + '">' + chatIcon + "<span>WhatsApp " + esc(meta.whatsapp.primary.display) + "</span></a>";
  html += '<a class="wa wa-ghost" href="' + esc(meta.whatsapp.secondary.url) + '">' + chatIcon + "<span>WhatsApp " + esc(meta.whatsapp.secondary.display) + "</span></a>";
  html += "</div>";
  html += '<p class="thanks">' + esc(how.thanks) + "</p>";
  html += '<p class="fine">' + linkify(meta.footer) + "</p>";
  html += "</footer>";
  return html;
}

const pageTitle = meta.brand + " · " + meta.catalog_title;
const pageDescription = meta.catalog_title + ". " + meta.tagline;
const coverPublic = publicUrl(meta.cover_image);
const pageUrl = siteUrl ? siteUrl + "/" : "";

const css = `
:root {
  --wine: #6a1220;
  --wine-deep: #4c0d18;
  --ink: #2a1418;
  --muted: #4e3338;
  --cream: #fbf6ef;
  --paper: #fffdf9;
  --gold: #c6a15b;
  --gold-soft: #e7d3a6;
  --line: rgba(93, 15, 29, 0.12);
  --wa: #075e54;
  --bar-h: 108px;
  color-scheme: light only;
}
* { box-sizing: border-box; }
html {
  scroll-behavior: auto;
  scroll-padding-top: calc(var(--bar-h) + 10px);
}
body {
  margin: 0;
  background: var(--wine);
  color: var(--ink);
  font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
  font-size: 17px;
  line-height: 1.45;
}
img, svg {
  filter: none;
  -webkit-filter: none;
  mix-blend-mode: normal;
}
img { max-width: 100%; }
button, input { font: inherit; }
:focus-visible { outline: 3px solid var(--wine); outline-offset: 2px; }
.topbar a:focus-visible,
.hero a:focus-visible,
.closing a:focus-visible,
.lb-close:focus-visible { outline-color: var(--gold-soft); }
::selection { background: var(--gold-soft); color: var(--wine-deep); }
.vh {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.skip {
  position: absolute;
  left: 8px;
  top: 8px;
  z-index: 80;
  background: var(--paper);
  color: var(--wine);
  padding: 10px 12px;
  transform: translateY(-140%);
}
.skip:focus { transform: none; }
.wrap {
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  min-height: 100vh;
  background: var(--cream);
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--wine);
  padding-top: env(safe-area-inset-top);
  border-bottom: 1px solid rgba(231, 211, 166, 0.35);
}
.brandrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px 2px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  color: var(--cream);
  text-decoration: none;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 1.2rem;
}
.brand img {
  width: 40px;
  height: 40px;
  object-fit: contain;
  display: block;
  background: transparent;
}
.up {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--gold-soft);
  color: var(--wine-deep);
  text-decoration: none;
  font-weight: 700;
  font-size: 0.95rem;
}
.tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 6px 10px 10px;
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar { display: none; }
.tabs a {
  flex: 1 1 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 44px;
  padding: 8px 2px;
  border: 1px solid rgba(231, 211, 166, 0.4);
  border-radius: 999px;
  color: var(--cream);
  text-decoration: none;
  font-size: 0.8rem;
  font-weight: 700;
  white-space: nowrap;
}
.tabs a.active {
  background: var(--cream);
  color: var(--wine);
  border-color: var(--cream);
}
.hero {
  background: var(--wine);
  color: var(--cream);
  text-align: center;
  padding: 18px 0 6px;
}
.hero h1 {
  margin: 0;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-weight: 500;
  font-size: clamp(2.2rem, 9vw, 2.8rem);
  line-height: 1.05;
  letter-spacing: 0.01em;
}
.subtitle {
  margin: 6px 16px 0;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-style: italic;
  font-size: 1.22rem;
  color: #f3e6c8;
}
.ornament {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin: 12px 0;
}
.ornament::before, .ornament::after {
  content: "";
  width: 56px;
  height: 1px;
  background: rgba(231, 211, 166, 0.85);
}
.ornament span {
  width: 7px;
  height: 7px;
  background: var(--gold-soft);
  transform: rotate(45deg);
}
.tagline {
  display: inline-block;
  max-width: calc(100% - 32px);
  margin: 0 16px;
  padding: 8px 14px;
  border-radius: 999px;
  background: var(--gold-soft);
  color: var(--wine-deep);
  font-weight: 700;
  font-size: 0.95rem;
  line-height: 1.3;
}
a.photo {
  position: relative;
  display: block;
  background: #f3ece3;
  line-height: 0;
}
a.photo img {
  width: 100%;
  height: auto;
  object-fit: contain;
  object-position: center center;
  display: block;
  background: #f3ece3;
}
a.cover {
  margin: 16px 16px 22px;
  padding: 8px;
  border: 1px solid var(--gold-soft);
  background: #5d0f1d;
}
.sec-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  padding: 18px 16px 0;
}
.sec-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-height: 124px;
  padding: 14px;
  text-decoration: none;
  color: var(--wine-deep);
  background: var(--paper);
  border: 1.5px solid var(--gold);
  border-radius: 18px;
  box-shadow: 0 8px 20px rgba(76, 13, 24, 0.05);
}
.sec-btn:active { background: #f3eadc; }
.sec-id {
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 1.55rem;
  line-height: 1.1;
}
.sec-title {
  display: block;
  margin-top: 4px;
  color: var(--muted);
  font-size: 0.86rem;
  line-height: 1.25;
}
.sec-count {
  margin-top: auto;
  padding-top: 10px;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 1.85rem;
  line-height: 1;
  color: var(--wine);
  font-variant-numeric: tabular-nums;
}
.how-jump { text-align: center; margin: 8px 16px 0; }
.how-jump a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--wine);
  font-weight: 700;
}
.index, .catalog-sec { padding: 8px 16px 12px; }
.index h2, .catalog-sec h2 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin: 18px 0 10px;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-weight: 500;
  font-size: 1.85rem;
  line-height: 1.15;
  color: #5d0f1d;
}
.h-count {
  font-variant-numeric: tabular-nums;
  font-size: 1.15rem;
  color: var(--wine);
}
.idx-sec {
  margin: 16px 0 0;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 1.15rem;
  font-weight: 500;
}
.idx-sec a { color: #5d0f1d; text-decoration: none; }
.idx {
  display: grid;
  grid-template-columns: 4.7rem minmax(0, 1fr) auto;
  column-gap: 8px;
  align-items: center;
  min-height: 48px;
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
  text-decoration: none;
  color: inherit;
}
.idx:active { background: rgba(106, 18, 32, 0.05); }
.idx-code { font-weight: 700; color: var(--wine); font-size: 0.92rem; }
.idx-name { min-width: 0; }
.idx-price {
  font-weight: 700;
  color: var(--wine);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.hint { margin: 14px 16px 0; color: var(--muted); font-size: 0.95rem; }
.card {
  background: var(--paper);
  border: 1px solid rgba(198, 161, 91, 0.8);
  border-top: 3px solid var(--gold);
  box-shadow: 0 12px 28px rgba(76, 13, 24, 0.06);
  margin: 0 0 18px;
}
.card-body { padding: 14px 14px 16px; }
.meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
}
.code {
  display: inline-block;
  padding: 3px 8px;
  border: 1px solid var(--gold);
  border-radius: 999px;
  background: var(--cream);
  color: #5d0f1d;
  font-weight: 700;
  font-size: 0.82rem;
  letter-spacing: 0.04em;
  line-height: 1.3;
}
.brand-name { color: var(--muted); font-size: 0.95rem; }
.name {
  margin: 8px 0 0;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 1.45rem;
  font-weight: 500;
  line-height: 1.2;
  color: var(--ink);
}
.desc { margin: 6px 0 0; color: var(--muted); overflow-wrap: anywhere; }
.price {
  margin: 12px 0 0;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 2.15rem;
  line-height: 1;
  color: var(--wine);
  font-variant-numeric: tabular-nums;
}
.stock {
  display: inline-block;
  margin: 8px 0 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: #f3eadc;
  color: var(--wine-deep);
  font-size: 0.92rem;
  font-weight: 700;
}
.stock.partial { background: #f4e0c0; }
.offer {
  margin-top: 12px;
  padding: 12px;
  background: #f7f1e6;
  border: 1px solid rgba(198, 161, 91, 0.85);
}
.offer-title { margin: 0 0 8px; font-weight: 700; color: #6d4a22; }
.combo-line { margin: 0 0 4px; }
.combo-price {
  margin: 0 0 8px;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-size: 1.7rem;
  line-height: 1;
  color: var(--wine);
  font-variant-numeric: tabular-nums;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  list-style: none;
  margin: 0;
  padding: 0;
}
.chip {
  flex: 1 1 46%;
  min-width: 0;
  padding: 8px 10px;
  background: var(--paper);
  border: 1px solid rgba(93, 15, 29, 0.14);
  border-radius: 10px;
}
.chip-code {
  display: block;
  color: var(--wine);
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.04em;
}
.chip-main { display: block; font-size: 0.98rem; }
.chip-left { display: block; margin-top: 2px; color: #5c3b16; font-size: 0.88rem; font-weight: 700; }
.savings {
  margin: 10px 0 0;
  padding-left: 10px;
  border-left: 3px solid var(--gold);
  color: var(--wine-deep);
  font-weight: 700;
}
.wa {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 54px;
  margin-top: 14px;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--wa);
  color: #fff;
  font-weight: 700;
  font-size: 1.05rem;
  text-align: center;
  text-decoration: none;
}
.wa:active { background: #054c44; }
.closing {
  background: var(--wine);
  color: var(--cream);
  padding: 28px 18px calc(28px + env(safe-area-inset-bottom));
}
.closing h2, .closing h3 {
  margin: 0;
  font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
  font-weight: 500;
  color: var(--cream);
}
.closing h2 { font-size: 1.9rem; line-height: 1.15; }
.lede { margin: 6px 0 0; color: #f3e6c8; font-family: Palatino, Georgia, serif; font-style: italic; font-size: 1.15rem; }
.steps { list-style: none; margin: 14px 0 0; padding: 0; }
.steps li {
  display: grid;
  grid-template-columns: 40px 1fr;
  gap: 10px;
  padding: 12px 0;
  border-top: 1px solid rgba(231, 211, 166, 0.28);
}
.step-num {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--gold-soft);
  border-radius: 50%;
  color: var(--gold-soft);
  font-family: Palatino, Georgia, serif;
  font-size: 1.1rem;
}
.steps h3 { margin: 0 0 4px; font-size: 1.15rem; }
.steps p, .note, .closing-line { margin: 0; color: #f6efe6; }
.note, .closing-line { text-align: center; margin-top: 8px; }
a.phone { color: inherit; font-weight: 700; white-space: nowrap; }
.bank {
  margin: 16px 0;
  padding: 14px 14px 12px;
  background: var(--cream);
  color: var(--ink);
  border: 1px solid var(--gold-soft);
}
.bank-name {
  margin: 0;
  font-family: Palatino, Georgia, serif;
  font-size: 1.6rem;
  color: #5d0f1d;
}
.bank .lbl {
  display: block;
  margin-top: 10px;
  color: var(--muted);
  font-size: 0.85rem;
}
.bank strong {
  display: block;
  color: #5d0f1d;
  font-size: 1.35rem;
  letter-spacing: 0.04em;
  font-variant-numeric: tabular-nums;
}
.bank .holder { font-size: 1rem; letter-spacing: 0.01em; line-height: 1.35; }
.wa-stack { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
.wa-stack .wa { margin-top: 0; }
.wa-ghost {
  background: transparent;
  color: var(--cream);
  box-shadow: inset 0 0 0 2px var(--gold-soft);
}
.wa-ghost:active { background: rgba(255, 255, 255, 0.06); }
.thanks {
  margin: 18px 0 8px;
  text-align: center;
  font-family: Palatino, Georgia, serif;
  font-style: italic;
  font-size: 1.25rem;
  color: #f3e6c8;
}
.fine { margin: 8px 0 0; text-align: center; color: #f0e0c4; font-size: 0.88rem; }
body.noscroll { position: fixed; width: 100%; overflow: hidden; }
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 64px 12px 78px;
  background: #14080c;
}
.lightbox[hidden] { display: none !important; }
.lb-close {
  position: absolute;
  top: max(10px, env(safe-area-inset-top));
  right: 10px;
  z-index: 2;
  min-height: 44px;
  padding: 0 14px;
  border: 1px solid var(--gold-soft);
  border-radius: 999px;
  background: var(--wine);
  color: var(--cream);
  font-weight: 700;
}
.lb-figure {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 100%;
  max-height: 100%;
}
.lightbox img {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: calc(100vh - 160px);
  max-height: calc(100dvh - 160px);
  object-fit: contain;
  background: transparent;
}
.lb-cap {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: max(14px, env(safe-area-inset-bottom));
  margin: 0;
  color: var(--cream);
  text-align: center;
  font-size: 0.95rem;
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
`.trim();

const clientJs = `
(function () {
  var bar = document.querySelector(".topbar");
  var tabs = document.querySelector(".tabs");
  var box = document.getElementById("lightbox");
  var lbImg = document.getElementById("lb-img");
  var lbCap = document.getElementById("lb-cap");
  var lastFocus = null;
  var scrollY = 0;
  var current = "";

  function syncBar() {
    if (!bar) return;
    document.documentElement.style.setProperty("--bar-h", bar.offsetHeight + "px");
    if (tabs) tabs.classList.toggle("can-scroll", tabs.scrollWidth > tabs.clientWidth + 2);
  }

  function spy() {
    var line = (bar ? bar.offsetHeight : 0) + 28;
    var id = "inicio";
    var nodes = document.querySelectorAll("[data-watch]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].getBoundingClientRect().top <= line) id = nodes[i].getAttribute("data-watch");
    }
    if (id === current) return;
    current = id;
    var links = document.querySelectorAll(".tabs a");
    for (var j = 0; j < links.length; j++) {
      var on = links[j].getAttribute("data-sec") === id;
      links[j].classList.toggle("active", on);
      if (on) {
        links[j].setAttribute("aria-current", "true");
        if (tabs) {
          var left = links[j].offsetLeft;
          var right = left + links[j].offsetWidth;
          if (left < tabs.scrollLeft || right > tabs.scrollLeft + tabs.clientWidth) {
            tabs.scrollLeft = Math.max(0, left - 16);
          }
        }
      } else {
        links[j].removeAttribute("aria-current");
      }
    }
  }

  function openBox(anchor) {
    var image = anchor.querySelector("img");
    lbImg.src = anchor.getAttribute("href");
    lbImg.alt = image ? image.alt : "";
    lbCap.textContent = image ? image.alt : "";
    scrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.top = "-" + scrollY + "px";
    document.body.classList.add("noscroll");
    box.hidden = false;
    lastFocus = anchor;
    var btn = box.querySelector(".lb-close");
    if (btn) btn.focus();
  }

  function closeBox() {
    if (box.hidden) return;
    box.hidden = true;
    lbImg.removeAttribute("src");
    lbImg.alt = "";
    lbCap.textContent = "";
    document.body.classList.remove("noscroll");
    document.body.style.top = "";
    window.scrollTo(0, scrollY);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  document.addEventListener("click", function (event) {
    var anchor = event.target.closest ? event.target.closest("a.photo") : null;
    if (!anchor) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openBox(anchor);
  });

  if (box) box.addEventListener("click", closeBox);
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeBox();
  });
  window.addEventListener("scroll", spy, { passive: true });
  window.addEventListener("hashchange", function () { syncBar(); spy(); });
  window.addEventListener("resize", function () { syncBar(); spy(); });
  syncBar();
  spy();
})();
`.trim();

const tabs = groups
  .map((group) => '<a href="#' + group.slug + '" data-sec="' + group.slug + '">' + esc(group.id) + "</a>")
  .join("");

const coverAlt = meta.brand + ". " + meta.catalog_title + ". " + meta.tagline;

const html = `<!DOCTYPE html>
<html lang="es-HN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light only">
<meta name="theme-color" content="#6a1220">
<meta name="format-detection" content="telephone=no, date=no, email=no, address=no">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(pageDescription)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="es_HN">
<meta property="og:site_name" content="${esc(meta.brand)}">
${pageUrl ? `<meta property="og:url" content="${esc(pageUrl)}">` : ""}
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(pageDescription)}">
<meta property="og:image" content="${esc(coverPublic)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${cover.width}">
<meta property="og:image:height" content="${cover.height}">
<meta property="og:image:alt" content="${esc(coverAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(pageTitle)}">
<meta name="twitter:description" content="${esc(pageDescription)}">
<meta name="twitter:image" content="${esc(coverPublic)}">
<link rel="icon" href="${esc(meta.logo_image)}" type="image/jpeg">
<link rel="apple-touch-icon" href="${esc(meta.logo_image)}">
<link rel="preload" as="image" href="${esc(meta.cover_image)}">
<style>
${css}
</style>
</head>
<body>
<a class="skip" href="#indice">Saltar al índice</a>
<div class="wrap">
<header class="topbar">
  <div class="brandrow">
    <a class="brand" href="#inicio">
      <img src="${esc(meta.logo_image)}" alt="" width="40" height="40">
      <span>${esc(meta.brand)}</span>
    </a>
    <a class="up" href="#inicio">Arriba</a>
  </div>
  <nav class="tabs" aria-label="Secciones">
    <a href="#inicio" data-sec="inicio" aria-current="true">Inicio</a>
    ${tabs}
  </nav>
</header>
<main>
  <section class="hero" id="inicio" data-watch="inicio">
    <h1>${esc(meta.brand)}</h1>
    <p class="subtitle">${esc(meta.catalog_title)}</p>
    <p class="ornament" aria-hidden="true"><span></span></p>
    <p class="tagline">${esc(meta.tagline)}</p>
    <a class="photo cover" href="${esc(meta.cover_image)}">
      <span class="vh">Ampliar foto: </span>
      <img src="${esc(meta.cover_image)}" alt="${esc(coverAlt)}" width="${cover.width}" height="${cover.height}" loading="eager" fetchpriority="high" decoding="async">
    </a>
  </section>
  ${renderSectionButtons()}
  ${renderIndex()}
  ${renderSections()}
</main>
${renderFooter()}
</div>
<div id="lightbox" class="lightbox" role="dialog" aria-modal="true" aria-label="Foto del producto" hidden>
  <button type="button" class="lb-close">Cerrar</button>
  <figure class="lb-figure">
    <img id="lb-img" alt="">
    <figcaption id="lb-cap"></figcaption>
  </figure>
</div>
<script>
${clientJs}
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(root, "index.html"), html);
console.log("index.html listo: " + products.length + " productos, " + groups.length + " secciones.");

#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = __dirname;
const data = JSON.parse(fs.readFileSync(path.join(root, "products.json"), "utf8"));
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const meta = data.meta;
const products = data.products;

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL:", msg);
  }
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

assert(products.length === 59, "se esperaban 59 productos, hay " + products.length);
assert(meta.product_count === products.length, "product_count no coincide");
assert(html.includes('lang="es-HN"'), "falta lang es-HN");
assert((html.match(/<h1[\s>]/g) || []).length === 1, "debe haber un solo h1");
assert(html.includes(esc(meta.brand)), "falta la marca");
assert(html.includes(esc(meta.tagline)), "falta el tagline");
assert(html.includes(esc(meta.catalog_title)), "falta el título del catálogo");
assert(html.includes('property="og:title"'), "falta og:title");
assert(html.includes('property="og:description"'), "falta og:description");
assert(html.includes('property="og:image"'), "falta og:image");
assert(html.includes(esc(meta.cover_image)), "falta la portada");
assert(html.includes("object-fit: contain"), "las fotos deben usar object-fit: contain");
assert(!/object-fit:\s*cover/.test(html), "no se debe recortar con object-fit: cover");
assert(!/filter:\s*(?!none\b)[a-z]/i.test(html), "no debe haber filtros sobre las fotos");
assert(!/crédito|credito|tarjeta de crédito/i.test(html), "no se debe mencionar crédito");
assert(!/cookie/i.test(html), "no debe haber aviso de cookies");
assert(!html.includes("Mikey"), "no se deben publicar notas internas");
assert(!html.includes("trío anterior"), "no se deben publicar notas internas");
assert(!html.includes("catalogo-definitivo"), "no se debe publicar la ruta interna");
assert(!html.includes("revista.py"), "no se debe publicar la fuente interna");

const articles = [...html.matchAll(/<article class="card" id="p-([^"]+)"[\s\S]*?<\/article>/g)];
assert(articles.length === products.length, "artículos " + articles.length + " !== productos " + products.length);

const byCode = new Map(articles.map((match) => [match[1], match[0]]));
const seen = new Set();

for (const product of products) {
  assert(!seen.has(product.code), "código repetido " + product.code);
  seen.add(product.code);
  const article = byCode.get(product.code);
  assert(article, "falta la ficha " + product.code);
  if (!article) continue;

  assert(article.includes(esc(product.name)), product.code + " sin nombre");
  assert(article.includes(esc(product.price_label)), product.code + " sin precio " + product.price_label);
  assert(article.includes(esc(product.description)), product.code + " sin descripción");
  if (product.brand) assert(article.includes(esc(product.brand)), product.code + " sin marca");
  assert(article.includes('href="' + product.whatsapp_order_url + '"'), product.code + " sin enlace de WhatsApp");
  assert(article.includes(">Pedir por WhatsApp<"), product.code + " sin botón Pedir por WhatsApp");
  assert(article.includes('src="' + esc(product.images[0]) + '"'), product.code + " sin foto");
  assert(fs.existsSync(path.join(root, product.images[0])), "no existe " + product.images[0]);

  const msg = meta.order_message_template.replaceAll("<CODE>", product.code);
  const expected =
    "https://wa.me/" + meta.whatsapp.primary.number + "?text=" + encodeURIComponent(msg);
  assert(product.whatsapp_order_url === expected, product.code + " enlace distinto de la plantilla");
  assert(article.includes(expected), product.code + " el HTML no usa el enlace de la plantilla");

  if (product.combo) {
    assert(article.includes(esc(product.combo.price_label)), product.code + " sin precio de combo");
    assert(article.includes(esc(product.combo.savings_text)), product.code + " sin texto de ahorro");
    if (product.combo.title) assert(article.includes(esc(product.combo.title)), product.code + " sin título de combo");
  }
  if (product.pieces_title) assert(article.includes(esc(product.pieces_title)), product.code + " sin pieces_title");
  for (const piece of product.pieces || []) {
    assert(article.includes(esc(piece.label)), product.code + " sin pieza " + piece.label);
    assert(article.includes(esc(piece.price_label)), product.code + " sin precio de pieza " + piece.price_label);
    assert(article.includes(esc(piece.code)), product.code + " sin código de pieza " + piece.code);
  }
  if (product.status === "partial") {
    assert(
      article.includes(esc(product.units_available) + " " + esc(product.units_meaning)),
      product.code + " sin piezas restantes"
    );
    for (const piece of product.pieces || []) {
      const word = piece.available === 1 ? "disponible" : "disponibles";
      assert(article.includes(piece.available + " " + word), product.code + " sin disponible de " + piece.code);
    }
  }
}

assert(html.includes(esc(meta.how_to_order_and_pay.title)), "falta Cómo pedir y pagar");
assert(html.includes(esc(meta.how_to_order_and_pay.subtitle)), "falta el subtítulo de pedido");
for (const step of meta.how_to_order_and_pay.steps) {
  assert(html.includes(esc(step.title)), "falta el paso " + step.title);
  for (const part of step.text.split(/\+504 3171-4540|\+504 9714-2569/)) {
    const piece = part.trim();
    if (piece) assert(html.includes(esc(piece)), "falta el texto del paso " + step.step);
  }
}
const bank = meta.how_to_order_and_pay.bank_block;
assert(html.includes(esc(bank.lempiras)), "falta cuenta en lempiras");
assert(html.includes(esc(bank.dollars)), "falta cuenta en dólares");
assert(html.includes(esc(bank.holder)), "falta el titular");
assert(html.includes(esc(bank.lempiras_label)), "falta etiqueta de lempiras");
assert(html.includes(esc(bank.dollars_label)), "falta etiqueta de dólares");
assert(html.includes(esc(meta.how_to_order_and_pay.note)), "falta la nota de precios");
assert(html.includes(esc(meta.how_to_order_and_pay.closing_line)), "falta la línea de cierre");
assert(html.includes(esc(meta.how_to_order_and_pay.thanks)), "falta el agradecimiento");
for (const part of meta.footer.split(/\s*·\s*|\+504 3171-4540|\+504 9714-2569/)) {
  const piece = part.trim();
  if (piece) assert(html.includes(esc(piece)), "falta el pie: " + piece);
}
assert(html.includes('href="' + meta.whatsapp.primary.url + '"'), "falta WhatsApp principal");
assert(html.includes('href="' + meta.whatsapp.secondary.url + '"'), "falta WhatsApp secundario");
assert(html.includes(esc(meta.whatsapp.primary.display)), "falta el número visible principal");
assert(html.includes(esc(meta.whatsapp.secondary.display)), "falta el número visible secundario");
assert((html.match(/Pedir por WhatsApp/g) || []).length === products.length, "cantidad de botones de pedido");
assert((html.match(/loading="lazy"/g) || []).length === products.length, "cada foto de producto debe ser lazy");
assert(html.includes('fetchpriority="high"'), "la portada debe tener prioridad de carga");

const indexChunk = html.split('id="indice"')[1].split('id="bbw"')[0];
for (const product of products) {
  assert(indexChunk.includes("p-" + product.code), "el índice no enlaza " + product.code);
  assert(indexChunk.includes(esc(product.price_label)), "el índice no muestra el precio de " + product.code);
}

function slugify(id) {
  return id
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

for (const section of meta.sections) {
  const count = products.filter((product) => product.section === section.id).length;
  assert(count === section.products, section.id + " meta " + section.products + " real " + count);
  assert(html.includes('id="' + slugify(section.id) + '"'), "falta la sección " + section.id);
}

assert(fs.existsSync(path.join(root, meta.cover_image)), "falta archivo de portada");
assert(fs.existsSync(path.join(root, meta.logo_image)), "falta archivo del logo");

if (failed) {
  console.error(failed + " comprobaciones fallaron");
  process.exit(1);
}
console.log("OK: " + products.length + " productos, enlaces, precios, combos, piezas y pie de pago.");

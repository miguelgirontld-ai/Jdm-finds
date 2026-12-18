# JDM Finds — Catálogo de Navidad 2026

Public one-link catalog for WhatsApp. No login, no password. Prices, photos, WhatsApp links, and payment text all come from `products.json`.

## Cómo actualizar

1. Reemplazá `products.json` con el archivo nuevo.
2. Reemplazá las fotos en `images/` (los nombres tienen que coincidir con el JSON). No recortes las fotos: la página las muestra completas.
3. Ejecutá `npm run build`. Eso vuelve a generar `index.html` desde el JSON.
4. Ejecutá `npm test`.
5. Hacé commit de `products.json`, `images/` e `index.html`, y republicá.

No edites `index.html` a mano. Si cambia el título, la portada o el texto de pedido, alcanza con el JSON y un build nuevo.

Para la vista previa del enlace en WhatsApp, generá con la dirección pública:

```bash
SITE_URL=https://tu-dominio.example npm run build
```

Sin `SITE_URL`, las etiquetas Open Graph usan la ruta de la portada (`images/REVISTA-portada.jpg`).

## Ver en el teléfono

```bash
npm start
```

Abre `http://127.0.0.1:4173` en el celular (mismo Wi-Fi: la IP de la computadora y el puerto 4173).

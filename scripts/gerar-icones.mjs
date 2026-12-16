// Gera os ícones do PWA (public/icons/*.png) a partir de um SVG do Papai Noel, com o Chromium do Playwright.
// Uso: node scripts/gerar-icones.mjs   (só precisa rodar de novo se mudar o desenho)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const face = (pad) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="#0d3a2a"/>
  <g transform="translate(${pad} ${pad}) scale(${(64 - 2 * pad) / 64})">
    <circle cx="32" cy="32" r="31" fill="#d62839"/>
    <circle cx="32" cy="38" r="15" fill="#fcd9c0"/>
    <path d="M14 31 C14 12 46 10 50 31Z" fill="#b5121f"/>
    <circle cx="51" cy="25" r="4.5" fill="#fff"/>
    <rect x="13" y="27" width="38" height="8" rx="4" fill="#fff"/>
    <path d="M17 41 C17 60 47 60 47 41 C42 50 22 50 17 41Z" fill="#fff"/>
    <path d="M32 44 C28 42 24 43 22 45 C26 47 30 46 32 45 C34 46 38 47 42 45 C40 43 36 42 32 44Z" fill="#fff" stroke="#d4d9e2" stroke-width=".5"/>
    <circle cx="27" cy="37" r="2" fill="#132119"/><circle cx="37" cy="37" r="2" fill="#132119"/>
    <circle cx="32" cy="41.5" r="3" fill="#e98b7a"/>
  </g>
</svg>`;

const out = [
  ["icon-192.png", 192, 0],
  ["icon-512.png", 512, 0],
  ["apple-touch-icon.png", 180, 0],
  ["maskable-512.png", 512, 9], // zona segura do ícone "maskable"
];

mkdirSync("public/icons", { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, pad] of out) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${face(pad)}`);
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: false });
  console.log("ícone", name);
}
await browser.close();

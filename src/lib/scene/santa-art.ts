/**
 * Desenho do Papai Noel: as 13 camadas em SVG (portadas de referencia/papai-noel-referencia.html).
 * Cada camada é rasterizada UMA vez num <canvas>; o movimento depois é só transform CSS.
 */

export interface Sprite {
  /** Caixa da camada no mundo da cena: [x, y, largura, altura]. */
  b: [number, number, number, number];
  /** Escala máxima de rasterização (fundo desfocado não precisa de nitidez). */
  low?: number;
  /** Conteúdo SVG (sem <svg>), usando os gradientes de DEFS. */
  s: string;
}

export const LAYER_NAMES = [
  "bg", "chair", "body", "headBack", "beard", "side", "stache", "nose", "specs", "brows", "hat", "pom", "arm",
] as const;
export type LayerName = (typeof LAYER_NAMES)[number];

/** Aleatório com a mesma assinatura da referência (só para espalhar tufos de barba e pelos do gorro). */
const R = (a: number, b: number): number => a + Math.random() * (b - a);

export const DEFS: string = `<defs>
<linearGradient id="wallG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a3a22"/><stop offset="1" stop-color="#2a110a"/></linearGradient>
<linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14254d"/><stop offset="1" stop-color="#4c6fa8"/></linearGradient>
<radialGradient id="skinG" cx=".45" cy=".38" r=".7"><stop offset="0" stop-color="#fcd9c0"/><stop offset=".75" stop-color="#f0b393"/><stop offset="1" stop-color="#d98d6e"/></radialGradient>
<radialGradient id="beardG" cx=".5" cy=".25" r=".85"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#eef0f4"/><stop offset="1" stop-color="#c9ced8"/></radialGradient>
<radialGradient id="puffG" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d4d9e2"/></radialGradient>
<linearGradient id="hatG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8333f"/><stop offset="1" stop-color="#93121d"/></linearGradient>
<linearGradient id="coatG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d92b38"/><stop offset="1" stop-color="#7c0f18"/></linearGradient>
<radialGradient id="cheekG"><stop offset="0" stop-color="#f26b6b" stop-opacity=".75"/><stop offset="1" stop-color="#f26b6b" stop-opacity="0"/></radialGradient>
<radialGradient id="noseG" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#f9ab98"/><stop offset="1" stop-color="#d4665a"/></radialGradient>
<radialGradient id="chairG" cx=".5" cy=".3" r=".8"><stop offset="0" stop-color="#2f6d4a"/><stop offset="1" stop-color="#11301f"/></radialGradient>
<filter id="blurBg" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="3.4"/></filter>
</defs>`;

/** Monta as camadas. Chamada por instância (os tufos são sorteados), nunca no topo do módulo. */
export function buildSprites(): Record<LayerName, Sprite> {
const bez=(a: number,b: number,c: number,d: number,t: number)=>{const u=1-t;return u*u*u*a+3*u*u*t*b+3*u*t*t*c+t*t*t*d};
let puffs='';
for(const s of [[134,292,118,366,134,452,200,496],[200,496,266,452,282,366,266,292]])
 for(let t=0;t<=1;t+=R(.035,.06)){const x=bez(s[0],s[2],s[4],s[6],t),y=bez(s[1],s[3],s[5],s[7],t),dx=200-x,dy=400-y,m=Math.hypot(dx,dy)||1,o=R(2,9);
  puffs+=`<circle cx="${(x+dx/m*o).toFixed(1)}" cy="${(y+dy/m*o).toFixed(1)}" r="${R(11,20).toFixed(1)}" fill="url(#puffG)"/>`}
for(let i=0;i<40;i++){const x=R(150,250),y=R(376,474);if(Math.abs(x-200)>(486-y)*.6)continue;puffs+=`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${R(8,15).toFixed(1)}" fill="url(#puffG)" opacity="${R(.35,.7).toFixed(2)}"/>`}
let fur='';for(let x=132;x<=268;x+=9)fur+=`<circle cx="${(x+R(-2,2)).toFixed(1)}" cy="${R(218,248).toFixed(1)}" r="${R(3,6).toFixed(1)}"/>`;

const SP = {
 bg:{b:[-500,-100,1400,900],low:1.2,s:`<g filter="url(#blurBg)">
  <rect x="-500" y="-100" width="1400" height="900" fill="url(#wallG)"/>
  <g stroke="#000" stroke-opacity=".18" stroke-width="3"><line x1="-500" y1="300" x2="900" y2="300"/><line x1="-500" y1="560" x2="900" y2="560"/></g>
  <rect x="-500" y="560" width="1400" height="340" fill="#3a1a0f"/>
  <rect x="22" y="78" width="104" height="132" rx="6" fill="url(#skyG)"/>
  <rect x="22" y="78" width="104" height="132" rx="6" fill="none" stroke="#f3e6d0" stroke-width="7"/>
  <line x1="74" y1="78" x2="74" y2="210" stroke="#f3e6d0" stroke-width="5"/><line x1="22" y1="144" x2="126" y2="144" stroke="#f3e6d0" stroke-width="5"/>
  <path d="M22 206 q52 -14 104 0 v6 h-104z" fill="#fff"/>
  <rect x="262" y="160" width="160" height="7" fill="#5b2f1a"/>
  <rect x="270" y="134" width="22" height="26" fill="#3fa7d6"/><rect x="294" y="140" width="18" height="20" fill="#f2c14e"/>
  <circle cx="335" cy="146" r="13" fill="#b8763f"/><circle cx="326" cy="134" r="6" fill="#b8763f"/><circle cx="344" cy="134" r="6" fill="#b8763f"/>
  <rect x="356" y="138" width="40" height="18" rx="3" fill="#e2394a"/><circle cx="364" cy="158" r="5" fill="#222"/><circle cx="388" cy="158" r="5" fill="#222"/>
  <rect x="-210" y="470" width="180" height="230" fill="#5c2b1a"/><rect x="-185" y="520" width="130" height="180" fill="#1a0905"/>
  <ellipse cx="-120" cy="650" rx="55" ry="40" fill="#ff8a2a" opacity=".85"/><ellipse cx="-120" cy="660" rx="30" ry="22" fill="#ffd27a"/>
  <g transform="translate(470 330)"><polygon points="0,0 -70,120 70,120" fill="#1f6b3f"/><polygon points="0,70 -95,210 95,210" fill="#1a5e37"/><polygon points="0,150 -120,310 120,310" fill="#154f2e"/>
   <polygon points="0,-22 7,-6 24,-6 10,4 15,20 0,10 -15,20 -10,4 -24,-6 -7,-6" fill="#ffd35a"/></g>
  <path d="M-500 70 Q -300 110 -100 70 T 300 70 T 700 70 T 1100 70" fill="none" stroke="#1d5a33" stroke-width="14"/></g>`},
 chair:{b:[36,144,328,582],s:`<path d="M62 726 L62 250 C62 170 120 150 200 150 C280 150 338 170 338 250 L338 726 Z" fill="url(#chairG)"/>
  <g fill="#0d2618" opacity=".55"><circle cx="120" cy="210" r="5"/><circle cx="200" cy="190" r="5"/><circle cx="280" cy="210" r="5"/><circle cx="160" cy="250" r="4"/><circle cx="240" cy="250" r="4"/></g>
  <path d="M40 726 L40 520 C40 470 70 455 95 470 L95 726 Z M360 726 L360 520 C360 470 330 455 305 470 L305 726Z" fill="#1b4a32"/>`},
 body:{b:[40,426,320,300],s:`<path d="M44 726 C 48 566 74 474 132 444 C 162 430 238 430 268 444 C 326 474 352 566 356 726 Z" fill="url(#coatG)"/>
  <path d="M120 470 C 110 520 104 600 102 726 M280 470 C 290 520 296 600 298 726" stroke="#6d0d15" stroke-width="3" fill="none" opacity=".5"/>
  <rect x="182" y="470" width="36" height="256" rx="10" fill="url(#puffG)"/>
  <rect x="44" y="640" width="312" height="34" fill="#1f1410"/><rect x="176" y="636" width="48" height="42" rx="5" fill="none" stroke="#e8c25a" stroke-width="6"/>`},
 headBack:{b:[120,220,160,156],s:`<ellipse cx="137" cy="302" rx="12" ry="19" fill="#e9a487"/><ellipse cx="263" cy="302" rx="12" ry="19" fill="#e9a487"/><ellipse cx="200" cy="298" rx="63" ry="74" fill="url(#skinG)"/>`},
 beard:{b:[94,266,212,256],s:`<path d="M134 292 C 118 366 134 452 200 496 C 266 452 282 366 266 292 C 260 334 242 360 200 361 C 158 360 140 334 134 292 Z" fill="url(#beardG)"/>${puffs}`},
 side:{b:[118,236,164,100],s:`<g fill="url(#puffG)"><ellipse cx="136" cy="262" rx="11" ry="22"/><ellipse cx="264" cy="262" rx="11" ry="22"/><circle cx="133" cy="285" r="10"/><circle cx="267" cy="285" r="10"/></g>
  <ellipse cx="164" cy="318" rx="20" ry="13" fill="url(#cheekG)"/><ellipse cx="236" cy="318" rx="20" ry="13" fill="url(#cheekG)"/>`},
 stache:{b:[120,314,160,48],s:`<path d="M200 326 C 184 320 162 324 150 334 C 140 342 128 339 125 330 C 126 350 146 358 170 352 C 186 348 196 341 200 338 Z" fill="url(#puffG)" stroke="#c8ccd4" stroke-width="1"/>
  <path d="M200 326 C 216 320 238 324 250 334 C 260 342 272 339 275 330 C 274 350 254 358 230 352 C 214 348 204 341 200 338 Z" fill="url(#puffG)" stroke="#c8ccd4" stroke-width="1"/>`},
 nose:{b:[182,298,36,33],s:`<ellipse cx="200" cy="314" rx="15" ry="13" fill="url(#noseG)"/><ellipse cx="195" cy="309" rx="4" ry="3" fill="#fff" opacity=".45"/>`},
 specs:{b:[134,268,132,42],s:`<path d="M164 280 q12 -8 24 0 M212 280 q12 -8 24 0" stroke="#d99a7d" stroke-width="1.4" fill="none" opacity=".7"/>
  <g fill="none" stroke="#c9a24a" stroke-width="2.4"><path d="M160 292 a16 13 0 0 0 32 0 Z" fill="#fff" fill-opacity=".07"/><path d="M208 292 a16 13 0 0 0 32 0 Z" fill="#fff" fill-opacity=".07"/><path d="M192 293 q8 -5 16 0"/><path d="M160 292 L140 286 M240 292 L260 286"/></g>`},
 brows:{b:[154,252,92,24],s:`<g fill="url(#puffG)" stroke="#c8ccd4" stroke-width=".8"><path d="M158 272 C 164 258 184 256 194 266 C 184 264 172 266 158 272 Z"/><path d="M242 272 C 236 258 216 256 206 266 C 216 264 228 266 242 272 Z"/></g>`},
 hat:{b:[118,118,218,140],s:`<path d="M134 238 C 128 168 176 124 230 130 C 284 136 324 182 330 250 C 318 240 300 206 272 192 L268 238 Z" fill="url(#hatG)"/>
  <path d="M175 150 C 200 136 240 138 262 150" stroke="#ff6b74" stroke-width="3" fill="none" opacity=".45"/>
  <rect x="124" y="214" width="152" height="38" rx="19" fill="url(#puffG)"/><g fill="#e4e8ee">${fur}</g>`},
 pom:{b:[302,232,52,52],s:`<circle cx="328" cy="258" r="18" fill="url(#puffG)"/><circle cx="322" cy="252" r="7" fill="#fff"/>`},
 arm:{b:[280,340,100,276],s:`<path d="M286 600 C 316 540 328 470 330 410 L 368 414 C 368 480 350 548 322 612 Z" fill="url(#coatG)"/>
  <rect x="322" y="396" width="52" height="24" rx="11" fill="url(#puffG)" transform="rotate(4 348 408)"/>
  <ellipse cx="350" cy="372" rx="21" ry="26" fill="#f4f4f6"/><ellipse cx="328" cy="384" rx="8" ry="13" fill="#e8e8ec" transform="rotate(-30 328 384)"/>
  <path d="M340 352 v18 M350 348 v20 M360 352 v18" stroke="#cfd2d8" stroke-width="2"/>`}
};
  return SP as unknown as Record<LayerName, Sprite>;
}

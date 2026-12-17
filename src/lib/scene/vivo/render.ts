/**
 * Foto viva, desenho em WebGL: a foto como textura sobre a malha deformada (malha.ts) e, por baixo do buraco
 * da boca, um "fundo" escuro com um leve tom de dentes em cima. Um único canvas; ~1.500 triângulos por quadro.
 */
import type { Malha } from "./malha";

const VS = `
attribute vec2 aPos;
attribute vec2 aUv;
uniform vec2 uEscala;
uniform vec2 uDesloc;
uniform vec2 uTela;
varying vec2 vUv;
void main() {
  vec2 p = aPos * uEscala + uDesloc;
  vec2 clip = (p / uTela) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vUv = aUv;
}`;

const FS = `
precision mediump float;
uniform sampler2D uFoto;
uniform float uModo;
uniform float uAbertura;
// caixa da boca na tela (px do canvas, origem embaixo à esquerda): x0, y0 (base), x1, y1 (topo)
uniform vec4 uBoca;
varying vec2 vUv;
void main() {
  vec3 foto = texture2D(uFoto, vUv).rgb;
  if (uModo < 0.5) {
    gl_FragColor = vec4(foto, 1.0);
    return;
  }
  // fundo da boca: sombra quente, mais escura no meio e nos cantos; dentes de cima sugeridos, língua embaixo
  float alt = max(1.0, uBoca.w - uBoca.y);
  float t = clamp((uBoca.w - gl_FragCoord.y) / alt, 0.0, 1.0);
  float lx = abs((gl_FragCoord.x - (uBoca.x + uBoca.z) * 0.5) / max(1.0, (uBoca.z - uBoca.x) * 0.5));
  vec3 escuro = vec3(0.13, 0.035, 0.035);
  vec3 cor = escuro;
  cor = mix(cor, vec3(0.80, 0.77, 0.72), smoothstep(0.30, 0.04, t) * 0.55 * (1.0 - smoothstep(0.35, 0.8, lx)));
  cor = mix(cor, vec3(0.42, 0.13, 0.13), smoothstep(0.62, 0.95, t) * 0.6 * (1.0 - smoothstep(0.3, 0.75, lx)));
  cor *= 1.0 - 0.55 * smoothstep(0.45, 1.0, lx);
  // começa com a própria foto (lábios/dentes da foto) e escurece conforme a boca abre
  float k = smoothstep(0.03, 0.2, uAbertura);
  gl_FragColor = vec4(mix(foto, cor, k), 1.0);
}`;

export interface VivoRender {
  /** Desenha com as posições (px da foto) e a abertura atual da boca. `cam` = escala e deslocamento extra (câmera na mão). */
  draw(pos: Float32Array, abertura: number, cam: { s: number; dx: number; dy: number }): void;
  /** Recalcula o tamanho do canvas e o enquadramento. */
  resize(): void;
  destroy(): void;
}

function compilar(gl: WebGLRenderingContext, tipo: number, src: string): WebGLShader {
  const sh = gl.createShader(tipo);
  if (!sh) throw new Error("sem shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`shader: ${log}`);
  }
  return sh;
}

/**
 * Cria o desenho. Lança Error se não houver WebGL (quem chama fica com a foto parada).
 * `enquadrar(telaW, telaH)` devolve escala e deslocamento (px da foto → px do canvas).
 */
export function criarRender(
  canvas: HTMLCanvasElement,
  foto: TexImageSource,
  malha: Malha,
  enquadrar: (w: number, h: number) => { s: number; ox: number; oy: number },
): VivoRender {
  const opcoes: WebGLContextAttributes = { alpha: false, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "default" };
  const gl = (canvas.getContext("webgl2", opcoes) ?? canvas.getContext("webgl", opcoes)) as WebGLRenderingContext | null;
  if (!gl) throw new Error("sem WebGL");
  const gl2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;

  const prog = gl.createProgram();
  if (!prog) throw new Error("sem programa");
  gl.attachShader(prog, compilar(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, compilar(gl, gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`programa: ${gl.getProgramInfoLog(prog)}`);
  gl.useProgram(prog);

  const aPos = gl.getAttribLocation(prog, "aPos");
  const aUv = gl.getAttribLocation(prog, "aUv");
  const uEscala = gl.getUniformLocation(prog, "uEscala");
  const uDesloc = gl.getUniformLocation(prog, "uDesloc");
  const uTela = gl.getUniformLocation(prog, "uTela");
  const uModo = gl.getUniformLocation(prog, "uModo");
  const uAbertura = gl.getUniformLocation(prog, "uAbertura");
  const uBoca = gl.getUniformLocation(prog, "uBoca");

  // textura da foto (mipmaps no WebGL2: a foto costuma ser maior que a tela)
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, foto);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (gl2) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  // --- foto: posições (dinâmicas), uv e índices ---
  const bufPos = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
  gl.bufferData(gl.ARRAY_BUFFER, malha.repouso.byteLength, gl.DYNAMIC_DRAW);
  const bufUv = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bufUv);
  gl.bufferData(gl.ARRAY_BUFFER, malha.uv, gl.STATIC_DRAW);
  const bufIdx = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, malha.tri, gl.STATIC_DRAW);

  // --- boca: leque com centro + anel (posições dinâmicas), uv do repouso e "v" ---
  const nAnel = malha.anelBoca.length;
  const bocaPos = new Float32Array((nAnel + 1) * 2);
  const bocaUv = new Float32Array((nAnel + 1) * 2);
  let cu = 0;
  let cv = 0;
  for (let j = 0; j < nAnel; j++) {
    const k = malha.anelBoca[j];
    bocaUv[(j + 1) * 2] = malha.uv[k * 2];
    bocaUv[(j + 1) * 2 + 1] = malha.uv[k * 2 + 1];
    cu += malha.uv[k * 2];
    cv += malha.uv[k * 2 + 1];
  }
  bocaUv[0] = cu / nAnel;
  bocaUv[1] = cv / nAnel;
  const bocaIdx = new Uint16Array(nAnel * 3);
  for (let j = 0; j < nAnel; j++) {
    bocaIdx[j * 3] = 0;
    bocaIdx[j * 3 + 1] = j + 1;
    bocaIdx[j * 3 + 2] = ((j + 1) % nAnel) + 1;
  }
  const bufBocaPos = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bufBocaPos);
  gl.bufferData(gl.ARRAY_BUFFER, bocaPos.byteLength, gl.DYNAMIC_DRAW);
  const bufBocaUv = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bufBocaUv);
  gl.bufferData(gl.ARRAY_BUFFER, bocaUv, gl.STATIC_DRAW);
  const bufBocaIdx = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufBocaIdx);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, bocaIdx, gl.STATIC_DRAW);

  let telaW = 1;
  let telaH = 1;
  let quadro = { s: 1, ox: 0, oy: 0 };

  function resize() {
    const dpr = Math.min(2, (typeof devicePixelRatio === "number" && devicePixelRatio) || 1);
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round((r.width || canvas.clientWidth || 390) * dpr));
    const h = Math.max(1, Math.round((r.height || canvas.clientHeight || 844) * dpr));
    if (w !== canvas.width || h !== canvas.height) {
      canvas.width = w;
      canvas.height = h;
    }
    telaW = w;
    telaH = h;
    quadro = enquadrar(w, h);
    gl!.viewport(0, 0, w, h);
  }
  resize();

  const ligar = (loc: number, buf: WebGLBuffer | null, tam: number) => {
    if (loc < 0) return;
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buf);
    gl!.enableVertexAttribArray(loc);
    gl!.vertexAttribPointer(loc, tam, gl!.FLOAT, false, 0, 0);
  };

  let perdido = false;
  const aoPerder = (e: Event) => {
    e.preventDefault();
    perdido = true;
  };
  canvas.addEventListener("webglcontextlost", aoPerder);

  return {
    draw(pos, abertura, cam) {
      if (perdido || gl.isContextLost()) return;
      const s = quadro.s * cam.s;
      // escala em torno do centro da tela, mais o deslocamento da "câmera na mão"
      const ox = quadro.ox * cam.s + (telaW * (1 - cam.s)) / 2 + cam.dx * telaW;
      const oy = quadro.oy * cam.s + (telaH * (1 - cam.s)) / 2 + cam.dy * telaH;
      gl.uniform2f(uEscala, s, s);
      gl.uniform2f(uDesloc, ox, oy);
      gl.uniform2f(uTela, telaW, telaH);
      gl.uniform1f(uAbertura, abertura);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);

      // 1) fundo da boca
      bocaPos[0] = 0;
      bocaPos[1] = 0;
      let bx0 = Infinity;
      let bx1 = -Infinity;
      let by0 = Infinity;
      let by1 = -Infinity;
      for (let j = 0; j < nAnel; j++) {
        const k = malha.anelBoca[j];
        const x = pos[k * 2];
        const y = pos[k * 2 + 1];
        bocaPos[(j + 1) * 2] = x;
        bocaPos[(j + 1) * 2 + 1] = y;
        bocaPos[0] += x / nAnel;
        bocaPos[1] += y / nAnel;
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
      // em px do canvas, com y de baixo para cima (gl_FragCoord)
      gl.uniform4f(uBoca, bx0 * s + ox, telaH - (by1 * s + oy), bx1 * s + ox, telaH - (by0 * s + oy));
      gl.bindBuffer(gl.ARRAY_BUFFER, bufBocaPos);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, bocaPos);
      ligar(aPos, bufBocaPos, 2);
      ligar(aUv, bufBocaUv, 2);
      gl.uniform1f(uModo, 1);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufBocaIdx);
      gl.drawElements(gl.TRIANGLES, bocaIdx.length, gl.UNSIGNED_SHORT, 0);

      // 2) a foto deformada por cima (com o buraco da boca)
      gl.bindBuffer(gl.ARRAY_BUFFER, bufPos);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
      ligar(aPos, bufPos, 2);
      ligar(aUv, bufUv, 2);
      gl.uniform1f(uModo, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
      gl.drawElements(gl.TRIANGLES, malha.tri.length, gl.UNSIGNED_SHORT, 0);
    },
    resize,
    destroy() {
      canvas.removeEventListener("webglcontextlost", aoPerder);
      try {
        for (const b of [bufPos, bufUv, bufIdx, bufBocaPos, bufBocaUv, bufBocaIdx]) gl.deleteBuffer(b);
        gl.deleteTexture(tex);
        gl.deleteProgram(prog);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        /* contexto já perdido */
      }
    },
  };
}

// Geometria do estádio: transforma o JSON do servidor em pontos e malhas 3D.
// A ideia central: todo ponto do estádio é "ponto base do anel + normal * d",
// onde d é a distância (em metros) até a borda do campo.
import * as THREE from "three";

/** Ponto do anel no trecho `seg`, na posição t (0..1) e a `d` metros do campo. */
export function ponto(seg, t, d) {
  if (seg.tipo === "reta") {
    const [x0, z0] = seg.p0;
    const [x1, z1] = seg.p1;
    const [nx, nz] = seg.normal;
    return { x: x0 + (x1 - x0) * t + nx * d, z: z0 + (z1 - z0) * t + nz * d, nx, nz };
  }
  const ang = ((seg.ang0 + (seg.ang1 - seg.ang0) * t) * Math.PI) / 180;
  const nx = Math.cos(ang);
  const nz = Math.sin(ang);
  const r = seg.raio + d;
  return { x: seg.centro[0] + nx * r, z: seg.centro[1] + nz * r, nx, nz };
}

/** Altura do degrau e distâncias de uma fileira (r começa em 0). */
export function fileira(nivel, r) {
  const d = nivel.d0 + r * nivel.profundidade;
  return { d, dCentro: d + nivel.profundidade / 2, y: nivel.altura0 + r * nivel.degrau };
}

// ---------------------------------------------------------------- cadeira
function fundir(geometrias) {
  const pos = [];
  const nor = [];
  const idx = [];
  let base = 0;
  for (const g of geometrias) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    for (let j = 0; j < g.index.count; j++) idx.push(g.index.getX(j) + base);
    base += p.count;
  }
  const saida = new THREE.BufferGeometry();
  saida.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  saida.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  saida.setIndex(idx);
  return saida;
}

/** Uma cadeira com assento e encosto (a frente aponta para +z). */
export function geometriaCadeira() {
  const assento = new THREE.BoxGeometry(0.5, 0.1, 0.46);
  assento.translate(0, 0.42, 0.03);
  const encosto = new THREE.BoxGeometry(0.5, 0.42, 0.07);
  encosto.translate(0, 0.7, -0.2);
  return fundir([assento, encosto]);
}

/** Matriz de uma cadeira: posição no degrau, virada para o campo. */
export function matrizCadeira(seg, nivel, r, t, saida = new THREE.Matrix4()) {
  const f = fileira(nivel, r);
  const p = ponto(seg, t, f.dCentro);
  const giro = Math.atan2(-p.nx, -p.nz); // +z local passa a apontar para o campo
  saida.makeRotationY(giro);
  saida.setPosition(p.x, f.y, p.z);
  return { matriz: saida, x: p.x, y: f.y, z: p.z, nx: p.nx, nz: p.nz };
}

// ---------------------------------------------------------------- arquibancada
/**
 * Perfil (corte lateral) da arquibancada: lista de pontos {d, y, tipo}.
 * `tipo` diz como pintar o trecho que TERMINA naquele ponto:
 * piso (onde se pisa), degrau (parte vertical) ou parede.
 */
export function perfilArquibancada(niveis) {
  const { inferior: inf, superior: sup } = niveis;
  const pts = [{ d: -0.4, y: 0, tipo: "parede" }, { d: -0.4, y: inf.altura0, tipo: "parede" }];

  const adicionarNivel = (n) => {
    for (let r = 0; r < n.fileiras; r++) {
      const f = fileira(n, r);
      if (r > 0) pts.push({ d: f.d, y: f.y, tipo: "degrau" });
      pts.push({ d: f.d + n.profundidade, y: f.y, tipo: "piso" });
    }
  };

  adicionarNivel(inf);
  const topoInferior = inf.altura0 + (inf.fileiras - 1) * inf.degrau;
  pts.push({ d: sup.d0, y: topoInferior, tipo: "piso" });          // corredor entre os níveis
  pts.push({ d: sup.d0, y: sup.altura0, tipo: "parede" });         // parede da frente do nível superior
  adicionarNivel(sup);
  const fimSuperior = fileira(sup, sup.fileiras - 1);
  const dFundo = fimSuperior.d + sup.profundidade + 0.6;
  pts.push({ d: dFundo, y: fimSuperior.y, tipo: "piso" });
  pts.push({ d: dFundo, y: 0, tipo: "parede" });
  return { pontos: pts, dFundo, yTopo: fimSuperior.y };
}

const COR_TIPO = {
  piso: new THREE.Color("#a7aebb"),
  degrau: new THREE.Color("#7b8392"),
  parede: new THREE.Color("#5d6573"),
};

/** Malha da arquibancada inteira: o perfil "varrido" ao redor do anel. */
export function malhaArquibancada(segmentos, perfil) {
  const pos = [];
  const cor = [];
  const idx = [];
  for (const seg of segmentos) {
    const n = seg.tipo === "reta" ? 1 : 14;
    for (let k = 0; k < perfil.length - 1; k++) {
      const a = perfil[k];
      const b = perfil[k + 1];
      const c = COR_TIPO[b.tipo];
      const base = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const pa = ponto(seg, t, a.d);
        const pb = ponto(seg, t, b.d);
        pos.push(pa.x, a.y, pa.z, pb.x, b.y, pb.z);
        cor.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
      for (let i = 0; i < n; i++) {
        const o = base + i * 2;
        idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cor, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Parede externa com textura de janelas (u acompanha o perímetro, v a altura). */
export function malhaFachada(segmentos, d, altura) {
  const pos = [];
  const uv = [];
  const idx = [];
  let percurso = 0;
  for (const seg of segmentos) {
    const n = seg.tipo === "reta" ? 1 : 14;
    const base = pos.length / 3;
    let anterior = null;
    for (let i = 0; i <= n; i++) {
      const p = ponto(seg, i / n, d);
      if (anterior) percurso += Math.hypot(p.x - anterior.x, p.z - anterior.z);
      anterior = p;
      pos.push(p.x, 0, p.z, p.x, altura, p.z);
      uv.push(percurso / 9, 0, percurso / 9, altura / 5);
    }
    for (let i = 0; i < n; i++) {
      const o = base + i * 2;
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

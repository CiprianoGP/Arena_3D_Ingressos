// Gramado, gols, chão, fachada e refletores.
import * as THREE from "three";
import { ponto } from "./geometria.js";

const PX_POR_METRO = 16;

/** Desenha o gramado (listras de corte e marcações oficiais) num canvas 2D. */
function texturaGramado(anel, campo) {
  const W = Math.round(anel.a * 2 * PX_POR_METRO);
  const H = Math.round(anel.b * 2 * PX_POR_METRO);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d");
  const X = (x) => W / 2 + x * PX_POR_METRO;
  const Z = (z) => H / 2 + z * PX_POR_METRO;
  const meioC = campo.comprimento / 2;
  const meioL = campo.largura / 2;

  c.fillStyle = "#235f2c";
  c.fillRect(0, 0, W, H);
  const faixas = 15;
  const largura = campo.comprimento / faixas;
  for (let i = 0; i < faixas; i++) {
    c.fillStyle = i % 2 ? "#2e8638" : "#359040";
    c.fillRect(X(-meioC + i * largura), Z(-meioL), largura * PX_POR_METRO + 1, campo.largura * PX_POR_METRO);
  }

  c.strokeStyle = "rgba(255,255,255,.92)";
  c.fillStyle = "rgba(255,255,255,.92)";
  c.lineWidth = 0.3 * PX_POR_METRO;
  const retangulo = (x0, z0, x1, z1) => c.strokeRect(X(x0), Z(z0), (x1 - x0) * PX_POR_METRO, (z1 - z0) * PX_POR_METRO);
  const circulo = (x, z, r, a0 = 0, a1 = Math.PI * 2) => {
    c.beginPath();
    c.arc(X(x), Z(z), r * PX_POR_METRO, a0, a1);
    c.stroke();
  };
  const ponto = (x, z) => {
    c.beginPath();
    c.arc(X(x), Z(z), 0.35 * PX_POR_METRO, 0, Math.PI * 2);
    c.fill();
  };

  retangulo(-meioC, -meioL, meioC, meioL);
  c.beginPath();
  c.moveTo(X(0), Z(-meioL));
  c.lineTo(X(0), Z(meioL));
  c.stroke();
  circulo(0, 0, 9.15);
  ponto(0, 0);

  const abertura = Math.acos((16.5 - 11) / 9.15); // trecho da meia-lua fora da grande área
  for (const lado of [-1, 1]) {
    const x = lado * meioC;
    retangulo(Math.min(x, x - lado * 16.5), -20.16, Math.max(x, x - lado * 16.5), 20.16);
    retangulo(Math.min(x, x - lado * 5.5), -9.16, Math.max(x, x - lado * 5.5), 9.16);
    ponto(x - lado * 11, 0);
    if (lado === 1) circulo(x - 11, 0, 9.15, Math.PI - abertura, Math.PI + abertura);
    else circulo(x + 11, 0, 9.15, -abertura, abertura);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a0 = sx === 1 ? (sz === 1 ? Math.PI : Math.PI * 1.5) : (sz === 1 ? Math.PI * 0.5 : 0);
    circulo(sx * meioC, sz * meioL, 1, a0, a0 + Math.PI / 2);
  }

  const textura = new THREE.CanvasTexture(canvas);
  textura.colorSpace = THREE.SRGBColorSpace;
  textura.anisotropy = 8;
  return textura;
}

function criarGol(lado, campo) {
  const g = new THREE.Group();
  const branco = new THREE.MeshLambertMaterial({ color: "#f4f6f8" });
  const poste = (x, z, altura) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, altura, 8), branco);
    m.position.set(x, altura / 2, z);
    return m;
  };
  g.add(poste(0, -3.66, 2.44), poste(0, 3.66, 2.44));
  const travessao = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 7.32, 8), branco);
  travessao.rotation.x = Math.PI / 2;
  travessao.position.set(0, 2.44, 0);
  g.add(travessao);
  const rede = new THREE.Mesh(
    new THREE.PlaneGeometry(7.32, 2.44),
    new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
  );
  rede.rotation.y = Math.PI / 2;
  rede.position.set(lado * 2.1, 1.22, 0);
  g.add(rede);
  g.position.x = lado * (campo.comprimento / 2);
  return g;
}

export function criarCampo(anel, campo) {
  const grupo = new THREE.Group();
  const gramado = new THREE.Mesh(
    new THREE.PlaneGeometry(anel.a * 2, anel.b * 2),
    new THREE.MeshLambertMaterial({ map: texturaGramado(anel, campo) }),
  );
  gramado.rotation.x = -Math.PI / 2;
  gramado.position.y = 0.02;
  grupo.add(gramado, criarGol(-1, campo), criarGol(1, campo));
  return grupo;
}

/** Chão em volta do estádio: um disco com degradê para sumir no escuro. */
export function criarChao() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const c = canvas.getContext("2d");
  const g = c.createRadialGradient(256, 256, 40, 256, 256, 256);
  g.addColorStop(0, "#2a3346");
  g.addColorStop(0.45, "#1d2536");
  g.addColorStop(1, "#0a1020");
  c.fillStyle = g;
  c.fillRect(0, 0, 512, 512);
  const textura = new THREE.CanvasTexture(canvas);
  textura.colorSpace = THREE.SRGBColorSpace;
  const chao = new THREE.Mesh(new THREE.CircleGeometry(700, 64), new THREE.MeshBasicMaterial({ map: textura }));
  chao.rotation.x = -Math.PI / 2;
  chao.position.y = -0.05;
  return chao;
}

export function texturaFachada() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d");
  c.fillStyle = "#1b2a47";
  c.fillRect(0, 0, 128, 128);
  c.fillStyle = "#26395f";
  for (let y = 0; y < 128; y += 32) c.fillRect(0, y, 128, 6);        // faixas horizontais
  for (let x = 0; x < 128; x += 32) {                                  // janelas iluminadas
    for (let y = 10; y < 128; y += 32) {
      c.fillStyle = (x + y) % 96 === 42 ? "#ffd27a" : "#324a78";
      c.fillRect(x + 6, y + 2, 20, 14);
    }
  }
  const textura = new THREE.CanvasTexture(canvas);
  textura.colorSpace = THREE.SRGBColorSpace;
  textura.wrapS = textura.wrapT = THREE.RepeatWrapping;
  textura.anisotropy = 4;
  return textura;
}

/** Quatro torres de refletores nos cantos, só para dar escala e clima. */
export function criarRefletores(segmentos, dFora) {
  const grupo = new THREE.Group();
  const aco = new THREE.MeshLambertMaterial({ color: "#4a5163" });
  const luz = new THREE.MeshBasicMaterial({ color: "#fff6d8" });
  for (const seg of segmentos.filter((s) => s.tipo === "curva")) {
    const p = ponto(seg, 0.5, dFora + 10);
    const torre = new THREE.Group();
    const mastro = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 52, 10), aco);
    mastro.position.y = 26;
    const painel = new THREE.Group();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
      const lampada = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 0.5), luz);
      lampada.position.set((j - 1.5) * 2.5, (i - 1) * 1.9, 0);
      painel.add(lampada);
    }
    const suporte = new THREE.Mesh(new THREE.BoxGeometry(11, 6.5, 0.4), aco);
    suporte.position.z = -0.3;
    painel.add(suporte);
    painel.position.y = 53;
    painel.rotation.order = "YXZ";
    painel.rotation.y = Math.atan2(-p.x, -p.z);   // a frente (+z) aponta para o centro do campo
    painel.rotation.x = 0.35;                      // e um pouco para baixo
    torre.add(mastro, painel);
    torre.position.set(p.x, 0, p.z);
    grupo.add(torre);
  }
  return grupo;
}

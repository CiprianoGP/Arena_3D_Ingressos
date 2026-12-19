// O estádio 3D: cena, cadeiras clicáveis e os três modos de câmera.
//
//  orbita  -> gira em volta do estádio (OrbitControls)
//  planta  -> visão de cima, com o nome de cada setor
//  assento -> câmera na altura dos olhos de quem está sentado; arraste para olhar em volta
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  fileira, geometriaCadeira, malhaArquibancada, malhaFachada, matrizCadeira, perfilArquibancada, ponto,
} from "./geometria.js";
import { criarCampo, criarChao, criarRefletores, texturaFachada } from "./campo.js";

const COR_OCUPADO = new THREE.Color("#343b4a");
const COR_SELECIONADO = new THREE.Color("#FFC247");
const BRANCO = new THREE.Color("#ffffff");
const FOV_ORBITA = 45;
const FOV_ASSENTO = 72;
const ALTURA_OLHOS = 1.2; // metros acima do degrau
const suave = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Estadio {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} layout  resposta de GET /api/estadio/layout
   * @param {object} ganchos aoClicarAssento(id), aoPassarSobre(id, x, y), aoMudarModo(modo, assentoId),
   *                         aoEscolherSetor(indice), rotulos (elemento HTML para os nomes dos setores)
   */
  constructor(canvas, layout, ganchos = {}) {
    this.canvas = canvas;
    this.layout = layout;
    this.ganchos = ganchos;
    this.modo = "orbita";
    this.assentoAtual = null;
    this.ocupados = new Set();
    this.selecionados = new Set();
    this.hoverId = null;
    this.setorDestaque = null;
    this.margemDireita = 0;
    this.margemBaixo = 0;
    this.voo = null;
    this.yaw = 0;
    this.pitch = 0;
    this.poseOrbita = null;
    this._tmp = new THREE.Color();
    this._matriz = new THREE.Matrix4();
    this._precisaRaycast = false;
    this._ponteiro = { x: 0, y: 0 };

    this._criarRenderizador();
    this._criarCenario();
    this._criarCadeiras();
    this._criarMarcadores();
    this._criarRotulos();
    this._ligarEntrada();
    this._observarTamanho();
    this._laco = this._laco.bind(this);
    requestAnimationFrame(this._laco);
  }

  // ------------------------------------------------------------ montagem
  _criarRenderizador() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#0a1020");
    this.scene.fog = new THREE.Fog("#0a1020", 420, 1100);
    this.camera = new THREE.PerspectiveCamera(FOV_ORBITA, 1, 0.3, 2500);
    this.camera.position.set(0, 160, 205);

    this.controles = new OrbitControls(this.camera, this.canvas);
    this.controles.target.set(0, 4, 0);
    this.controles.enableDamping = true;
    this.controles.dampingFactor = 0.08;
    this.controles.minDistance = 25;
    this.controles.maxDistance = 520;
    this.controles.maxPolarAngle = Math.PI / 2 - 0.04; // não deixa passar para baixo do chão
    this.reduzirMovimento = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.controles.autoRotate = !this.reduzirMovimento; // giro lento até a pessoa mexer
    this.controles.autoRotateSpeed = 0.55;
    this.controles.addEventListener("start", () => { this.controles.autoRotate = false; });
    this.controles.update();

    this.scene.add(new THREE.HemisphereLight("#b9ccff", "#2a2f3d", 1.15));
    const sol = new THREE.DirectionalLight("#fff0d6", 1.5);
    sol.position.set(90, 160, 70);
    this.scene.add(sol);
  }

  _criarCenario() {
    const { anel, campo, niveis, segmentos } = this.layout;
    this.scene.add(criarChao(), criarCampo(anel, campo));

    const perfil = perfilArquibancada(niveis);
    this.terraco = new THREE.Mesh(
      malhaArquibancada(segmentos, perfil.pontos),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    this.fachada = new THREE.Mesh(
      malhaFachada(segmentos, perfil.dFundo + 0.05, perfil.yTopo + 4.5),
      new THREE.MeshLambertMaterial({ map: texturaFachada(), side: THREE.DoubleSide }),
    );
    this.scene.add(this.terraco, this.fachada, criarRefletores(segmentos, perfil.dFundo));
  }

  _criarCadeiras() {
    const { setores, segmentos, niveis, categorias, total_assentos: total } = this.layout;
    const geometria = geometriaCadeira();
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.corCategoria = Object.fromEntries(categorias.map((c) => [c.id, new THREE.Color(c.cor)]));

    this.setorDoAssento = new Uint8Array(total + 2);
    this.px = new Float32Array(total + 2);
    this.py = new Float32Array(total + 2);
    this.pz = new Float32Array(total + 2);
    this.pnx = new Float32Array(total + 2);
    this.pnz = new Float32Array(total + 2);
    this.malhas = [];

    setores.forEach((s, indice) => {
      const seg = segmentos[s.segmento];
      const nivel = niveis[s.nivel];
      const malha = new THREE.InstancedMesh(geometria, material, s.total);
      malha.userData.setor = indice;
      const cor = this.corCategoria[s.categoria];
      let k = 0;
      s.fileiras.forEach((quantidade, f) => {
        for (let n = 0; n < quantidade; n++, k++) {
          const t = s.t0 + ((n + 0.5) / quantidade) * (s.t1 - s.t0);
          const c = matrizCadeira(seg, nivel, f, t, this._matriz);
          malha.setMatrixAt(k, c.matriz);
          malha.setColorAt(k, cor);
          const id = s.primeiro_assento + k;
          this.setorDoAssento[id] = indice;
          this.px[id] = c.x; this.py[id] = c.y; this.pz[id] = c.z; this.pnx[id] = c.nx; this.pnz[id] = c.nz;
        }
      });
      malha.instanceMatrix.needsUpdate = true;
      malha.computeBoundingSphere();
      this.scene.add(malha);
      this.malhas.push(malha);
    });
    this.alvosPick = [...this.malhas, this.terraco, this.fachada];
    this.raycaster = new THREE.Raycaster();
  }

  _criarMarcadores() {
    // Cadeiras têm meio metro: de longe somem. Um pino em cima mostra onde está cada escolha.
    const geo = new THREE.ConeGeometry(0.55, 2.2, 14);
    geo.rotateX(Math.PI); // ponta para baixo
    const fazer = (cor) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: cor, depthTest: false, transparent: true }));
      m.renderOrder = 10;
      m.visible = false;
      this.scene.add(m);
      return m;
    };
    this.pinos = Array.from({ length: 6 }, () => fazer("#FFC247"));
    this.pinoHover = fazer("#ffffff");
    this.pinoHover.material.opacity = 0.85;
  }

  _criarRotulos() {
    this.rotulos = [];
    const raiz = this.ganchos.rotulos;
    if (!raiz) return;
    const { setores, segmentos, niveis, categorias } = this.layout;
    setores.forEach((s, indice) => {
      const seg = segmentos[s.segmento];
      const nivel = niveis[s.nivel];
      const f = fileira(nivel, Math.floor(s.fileiras.length / 2));
      const p = ponto(seg, (s.t0 + s.t1) / 2, f.dCentro);
      const cat = categorias.find((c) => c.id === s.categoria);
      const el = document.createElement("button");
      el.type = "button";
      el.className = "rotulo-setor";
      el.textContent = s.codigo.replace("-", " ");
      el.style.setProperty("--cor", cat.cor);
      el.setAttribute("aria-label", `Ver o setor ${s.nome}`);
      el.addEventListener("click", () => this.ganchos.aoEscolherSetor?.(indice));
      raiz.appendChild(el);
      this.rotulos.push({ el, pos: new THREE.Vector3(p.x, f.y + 1, p.z) });
    });
  }

  // ------------------------------------------------------------ entrada
  _ligarEntrada() {
    const c = this.canvas;
    let inicio = null;

    c.addEventListener("pointerdown", (e) => {
      inicio = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (this.modo === "assento" && !this.voo) {
        this._olhando = { x: e.clientX, y: e.clientY };
        c.setPointerCapture(e.pointerId);
      }
    });
    c.addEventListener("pointermove", (e) => {
      this.controles.autoRotate = false;   // quem mexe o mouse quer escolher: o estádio para de girar
      this._ponteiro = { x: e.clientX, y: e.clientY };
      if (this._olhando) {
        const k = 0.0045 * (this.camera.fov / FOV_ASSENTO);
        this.yaw += (e.clientX - this._olhando.x) * k;
        this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this._olhando.y) * k, -1.2, 1.2);
        this._olhando = { x: e.clientX, y: e.clientY };
        this._aplicarOlhar();
      } else if (e.pointerType === "mouse" && e.buttons === 0) {
        this._precisaRaycast = true;
      }
    });
    const soltar = (e) => {
      this._olhando = null;
      if (inicio && this.modo !== "assento" && e.type === "pointerup") {
        const moveu = Math.abs(e.clientX - inicio.x) + Math.abs(e.clientY - inicio.y);
        if (moveu < 6 && performance.now() - inicio.t < 600) {
          const id = this._assentoSob(e.clientX, e.clientY);
          if (id) this.ganchos.aoClicarAssento?.(id);
        }
      }
      inicio = null;
    };
    c.addEventListener("pointerup", soltar);
    c.addEventListener("pointercancel", soltar);
    c.addEventListener("pointerleave", () => this._definirHover(null));
    c.addEventListener("wheel", (e) => {
      this.controles.autoRotate = false;
      if (this.modo !== "assento") return;
      e.preventDefault();
      this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + Math.sign(e.deltaY) * 3, 30, 95);
      this.camera.updateProjectionMatrix();
    }, { passive: false });
    c.addEventListener("keydown", (e) => {
      if (this.modo !== "assento") return;
      const passo = 0.09;
      if (e.key === "ArrowLeft") this.yaw += passo;
      else if (e.key === "ArrowRight") this.yaw -= passo;
      else if (e.key === "ArrowUp") this.pitch = Math.min(1.2, this.pitch + passo);
      else if (e.key === "ArrowDown") this.pitch = Math.max(-1.2, this.pitch - passo);
      else return;
      e.preventDefault();
      this._aplicarOlhar();
    });
  }

  _observarTamanho() {
    this._ajustar = () => {
      const w = this.canvas.clientWidth || 1;
      const h = this.canvas.clientHeight || 1;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      if (this.margemDireita > 0 || this.margemBaixo > 0) this.camera.setViewOffset(w, h, this.margemDireita / 2, this.margemBaixo / 2, w, h);
      else this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(this._ajustar).observe(this.canvas);
    this._ajustar();
  }

  /** Quanto da tela está coberto pelo painel: o estádio se centraliza no espaço que sobra. */
  definirMargens(direita, baixo = 0) {
    this.margemDireita = direita;
    this.margemBaixo = baixo;
    this._ajustar();
  }

  // ------------------------------------------------------------ escolha de assentos
  _assentoSob(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const acertos = this.raycaster.intersectObjects(this.alvosPick, false);
    const primeiro = acertos[0];
    if (!primeiro || primeiro.instanceId === undefined) return null; // nada, ou uma parede na frente
    return this.layout.setores[primeiro.object.userData.setor].primeiro_assento + primeiro.instanceId;
  }

  infoAssento(id) {
    const indice = this.setorDoAssento[id];
    const setor = this.layout.setores[indice];
    let k = id - setor.primeiro_assento;
    let fila = 0;
    while (k >= setor.fileiras[fila]) { k -= setor.fileiras[fila]; fila++; }
    return { id, indice, setor, fila: fila + 1, numero: k + 1 };
  }

  posicaoAssento(id) {
    return new THREE.Vector3(this.px[id], this.py[id], this.pz[id]);
  }

  /** Onde o assento aparece na tela (px da janela). Serve para testes e dicas. */
  telaDoAssento(id) {
    const v = this.posicaoAssento(id);
    v.y += 0.5;
    v.project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, visivel: v.z < 1 };
  }

  // ------------------------------------------------------------ cores
  _corDe(id) {
    if (this.selecionados.has(id)) return COR_SELECIONADO;
    if (this.ocupados.has(id)) return COR_OCUPADO;
    const indice = this.setorDoAssento[id];
    const cor = this._tmp.copy(this.corCategoria[this.layout.setores[indice].categoria]);
    if (id === this.hoverId) cor.lerp(BRANCO, 0.6);
    else if (indice === this.setorDestaque) cor.lerp(BRANCO, 0.35);
    return cor;
  }

  _pintar(id) {
    const indice = this.setorDoAssento[id];
    const malha = this.malhas[indice];
    malha.setColorAt(id - this.layout.setores[indice].primeiro_assento, this._corDe(id));
    malha.instanceColor.needsUpdate = true;
  }

  definirOcupados(ids) {
    const novos = new Set(ids);
    const mudou = [];
    for (const id of this.ocupados) if (!novos.has(id)) mudou.push(id);
    for (const id of novos) if (!this.ocupados.has(id)) mudou.push(id);
    this.ocupados = novos;
    mudou.forEach((id) => this._pintar(id));
  }

  definirSelecionados(ids) {
    const antes = this.selecionados;
    this.selecionados = new Set(ids);
    for (const id of antes) if (!this.selecionados.has(id)) this._pintar(id);
    for (const id of this.selecionados) if (!antes.has(id)) this._pintar(id);
    this.pinos.forEach((p, i) => {
      const id = [...this.selecionados][i];
      p.visible = id !== undefined;
      p.userData.id = id;
    });
  }

  _definirHover(id) {
    if (id === this.hoverId) return;
    const antigo = this.hoverId;
    this.hoverId = id;
    if (antigo) this._pintar(antigo);
    if (id) this._pintar(id);
    this.pinoHover.userData.id = id;
    this.pinoHover.visible = !!id && !this.selecionados.has(id);
    this.canvas.style.cursor = id && !this.ocupados.has(id) ? "pointer" : "";
    this.ganchos.aoPassarSobre?.(id, this._ponteiro.x, this._ponteiro.y);
  }

  /** Clareia os lugares livres de um setor (ou limpa, com null). */
  destacarSetor(indice) {
    const antigo = this.setorDestaque;
    this.setorDestaque = indice;
    for (const i of [antigo, indice]) {
      if (i == null) continue;
      const s = this.layout.setores[i];
      for (let id = s.primeiro_assento; id < s.primeiro_assento + s.total; id++) this._pintar(id);
    }
  }

  // ------------------------------------------------------------ câmera
  _alvoAtual() {
    if (this.modo === "assento" || this.voo) {
      return new THREE.Vector3(0, 0, -30).applyQuaternion(this.camera.quaternion).add(this.camera.position);
    }
    return this.controles.target.clone();
  }

  _voar(pos, alvo, fov, segundos = 1.15) {
    if (this.reduzirMovimento) segundos = 0.01;   // quem pediu menos movimento recebe a câmera já no destino
    this.controles.autoRotate = false;
    this.controles.enabled = false;
    return new Promise((resolve) => {
      this.voo = {
        t0: performance.now(), dur: segundos * 1000, resolve,
        p0: this.camera.position.clone(), a0: this._alvoAtual(), p1: pos, a1: alvo,
        f0: this.camera.fov, f1: fov,
      };
    });
  }

  _passoVoo(agora) {
    const v = this.voo;
    if (!v) return;
    const t = Math.min(1, (agora - v.t0) / v.dur);
    const e = suave(t);
    this.camera.position.lerpVectors(v.p0, v.p1, e);
    this.camera.fov = v.f0 + (v.f1 - v.f0) * e;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(new THREE.Vector3().lerpVectors(v.a0, v.a1, e));
    if (t >= 1) {
      this.voo = null;
      if (this.modo === "assento") {
        const euler = new THREE.Euler().setFromQuaternion(this.camera.quaternion, "YXZ");
        this.yaw = euler.y;
        this.pitch = euler.x;
      } else {
        this.controles.target.copy(v.a1);
        this.controles.enabled = true;
        this.controles.update();
      }
      v.resolve();
    }
  }

  _guardarPoseOrbita() {
    if (this.modo === "orbita" && !this.voo) {
      this.poseOrbita = { pos: this.camera.position.clone(), alvo: this.controles.target.clone() };
    }
  }

  _mudarModo(modo, assentoId = null) {
    this.modo = modo;
    this.assentoAtual = assentoId;
    this.canvas.classList.toggle("modo-assento", modo === "assento");
    this.ganchos.aoMudarModo?.(modo, assentoId);
  }

  irParaOrbita() {
    const padrao = { pos: new THREE.Vector3(0, 160, 205), alvo: new THREE.Vector3(0, 4, 0) };
    // Se já está em órbita, o botão serve para "voltar à visão inicial".
    const pose = this.modo === "orbita" ? padrao : (this.poseOrbita ?? padrao);
    this._definirHover(null);
    this._mudarModo("orbita");
    return this._voar(pose.pos.clone(), pose.alvo.clone(), FOV_ORBITA);
  }

  irParaPlanta() {
    this._guardarPoseOrbita();
    this._definirHover(null);
    this._mudarModo("planta");
    return this._voar(new THREE.Vector3(0, 290, 0.5), new THREE.Vector3(0, 0, 0), FOV_ORBITA, 1.3);
  }

  verDoAssento(id) {
    this._guardarPoseOrbita();
    this._definirHover(null);
    const olhos = this.posicaoAssento(id);
    olhos.y += ALTURA_OLHOS;
    olhos.x -= this.pnx[id] * 0.1;   // um pouco para a frente, como quem se inclina
    olhos.z -= this.pnz[id] * 0.1;
    this._mudarModo("assento", id);
    return this._voar(olhos, new THREE.Vector3(0, 0.6, 0), FOV_ASSENTO, 1.6);
  }

  /** Leva a câmera até ficar de frente para o setor, vindo do lado do campo. */
  irParaSetor(indice) {
    const s = this.layout.setores[indice];
    const seg = this.layout.segmentos[s.segmento];
    const nivel = this.layout.niveis[s.nivel];
    const f = fileira(nivel, Math.floor(s.fileiras.length / 2));
    const p = ponto(seg, (s.t0 + s.t1) / 2, f.dCentro);
    const alvo = new THREE.Vector3(p.x, f.y, p.z);
    const pos = new THREE.Vector3(p.x - p.nx * 85, f.y + 70, p.z - p.nz * 85);
    this.destacarSetor(indice);
    this._mudarModo("orbita");
    return this._voar(pos, alvo, FOV_ORBITA);
  }

  _aplicarOlhar() {
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  // ------------------------------------------------------------ laço de desenho
  _escalarPino(pino, id) {
    const alt = this.py[id];
    const dist = this.camera.position.distanceTo(new THREE.Vector3(this.px[id], alt, this.pz[id]));
    const escala = THREE.MathUtils.clamp(dist / 38, 1, 9);
    pino.scale.setScalar(escala);
    pino.position.set(this.px[id], alt + 0.9 + 1.1 * escala, this.pz[id]);
  }

  _atualizarPinos() {
    const ver = this.modo !== "assento";
    for (const p of this.pinos) {
      if (p.visible && ver) this._escalarPino(p, p.userData.id);
      p.material.visible = ver;
    }
    const h = this.pinoHover;
    h.material.visible = ver;
    if (h.visible && ver) this._escalarPino(h, h.userData.id);
  }

  _atualizarRotulos() {
    const ativo = this.modo === "planta" && !this.voo;
    const r = this.canvas.getBoundingClientRect();
    for (const { el, pos } of this.rotulos) {
      el.hidden = !ativo;
      if (!ativo) continue;
      const v = pos.clone().project(this.camera);
      el.style.transform = `translate(${r.left + ((v.x + 1) / 2) * r.width}px, ${r.top + ((1 - v.y) / 2) * r.height}px) translate(-50%, -50%)`;
    }
  }

  _laco(agora) {
    requestAnimationFrame(this._laco);
    this._passoVoo(agora);
    if (this.controles.enabled && !this.voo) this.controles.update();
    if (this._precisaRaycast && this.modo !== "assento" && !this.voo) {
      this._precisaRaycast = false;
      this._definirHover(this._assentoSob(this._ponteiro.x, this._ponteiro.y));
    }
    this._atualizarPinos();
    this._atualizarRotulos();
    this.renderer.render(this.scene, this.camera);
  }
}

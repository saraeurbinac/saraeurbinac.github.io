/*
	Autor:
		Sara Urbina

	HalftoneText
		Dibuja el texto HTML de un elemento como semitono CMYK (cuatricromía)
		en un canvas de three.js, imitando el proceso de Photoshop:
			1. Texto + field blur (desenfoque irregular)
			2. Color halftone (radio máximo del punto)
		Al pasar el ratón, los puntos dentro del radio de influencia
		cambian del ángulo base a los ángulos de cada canal.

		Unidades: todos los valores en px son px de un lienzo de 3000px de ancho
		(como el archivo de Photoshop). Se escalan al ancho real del elemento.

	Index:
		1 -- Shaders
		2 -- Utils
		3 -- Class
*/

import * as THREE from 'three';
import TextBlur from './blur.js';


/* 1 -- Shaders */

const vertexShader = /* glsl */ `
	void main() {
		gl_Position = vec4(position.xy, 0.0, 1.0);
	}
`;

const fragmentShader = /* glsl */ `
	precision highp float;

	uniform sampler2D uTex;       // tono del texto, ya desenfocado (fieldShader)
	uniform vec2  uRes;           // tamaño del canvas en px reales
	uniform float uCell;          // tamaño de celda de la trama (px reales)
	uniform vec4  uAngles;        // ángulos C, M, Y, K dentro del radio (radianes)
	uniform float uBase;          // ángulo base (radianes)
	uniform vec2  uMouse;         // cursor en px reales (origen abajo-izquierda)
	uniform float uStrength;      // 0..1, aparece / desaparece al entrar / salir
	uniform float uRadius;        // radio de influencia (px reales)
	uniform float uSoft;          // 0 = borde duro, 1 = degradado completo
	uniform float uIntro;         // 0..1 progreso de la animación de entrada
	uniform float uIntroRandom;   // 0 = barrido izquierda-derecha, 1 = totalmente al azar
	uniform float uIntroGrow;     // parte de la entrada que tarda cada punto en crecer (0..1)
	uniform vec2  uSweep;         // x inicial y ancho del texto (px reales), para el barrido
	uniform vec4  uDensity;       // carga de tinta por canal (C, M, Y, K)
	uniform vec3  uInkC;
	uniform vec3  uInkM;
	uniform vec3  uInkY;
	uniform vec3  uInkK;
	uniform vec3  uPaper;

	float hash(vec2 p) {
		p = fract(p * vec2(123.34, 456.21));
		p += dot(p, p + 45.32);
		return fract(p.x * p.y);
	}

	// tono del texto en un punto
	float coverage(vec2 p) {
		return texture2D(uTex, p / uRes).r;
	}

	float influence(vec2 p) {
		float d = length(p - uMouse);
		return uStrength * (1.0 - smoothstep(uRadius * (1.0 - uSoft), uRadius, d));
	}

	// entrada: cuánto ha crecido un punto (0..1), con un retraso propio
	float introScale(vec2 cc, vec2 center, float ch) {
		if (uIntro >= 1.0) return 1.0;
		float sweep = clamp((center.x - uSweep.x) / max(uSweep.y, 1.0), 0.0, 1.0);
		float rnd = hash(cc + vec2(ch * 37.17, ch * 11.73));
		float delay = mix(sweep, rnd, uIntroRandom) * (1.0 - uIntroGrow);
		float g = clamp((uIntro - delay) / uIntroGrow, 0.0, 1.0);
		return 1.0 - pow(1.0 - g, 3.0); // ease out
	}

	// una plancha de trama girada 'ang'
	// mode 0: plancha completa · 1: fuera del radio · 2: dentro del radio
	float screenLayer(vec2 frag, float ang, float density, float mode, float ch) {
		float s = sin(ang), c = cos(ang);
		mat2 rot = mat2(c, -s, s, c);
		mat2 inv = mat2(c, s, -s, c);

		vec2 origin = uRes * 0.5;
		vec2 q = (rot * (frag - origin)) / uCell;
		vec2 cell = floor(q);
		float aa = 1.0 / uCell;
		float ink = 0.0;

		for (int i = -1; i <= 1; i++) {
			for (int j = -1; j <= 1; j++) {
				vec2 cc = cell + vec2(float(i), float(j)) + 0.5;
				vec2 center = inv * (cc * uCell) + origin;
				float v = clamp(coverage(center) * density, 0.0, 1.0);

				// cada punto decide por su centro si está dentro o fuera del radio
				if (mode > 0.5) {
					float w = influence(center);
					v *= mode < 1.5 ? 1.0 - w : w;
				}

				// área proporcional al tono; al 100% el radio es el radio máximo
				float r = sqrt(v) * 0.7071 * introScale(cc, center, ch);
				float d = length(q - cc);
				// clamp(r / aa): un punto de radio 0 no deja rastro (antes quedaba un píxel al 50%)
				ink = max(ink, clamp((r - d) / aa * 0.5 + 0.5, 0.0, 1.0) * clamp(r / aa, 0.0, 1.0) * step(0.004, v));
			}
		}
		return ink;
	}

	float channel(vec2 frag, float target, float density, bool near, float ch) {
		if (!near || abs(target - uBase) < 0.001) return screenLayer(frag, uBase, density, 0.0, ch);
		return max(screenLayer(frag, uBase, density, 1.0, ch), screenLayer(frag, target, density, 2.0, ch + 4.0));
	}

	void main() {
		vec2 frag = gl_FragCoord.xy;
		bool near = uStrength > 0.001 && length(frag - uMouse) < uRadius + uCell * 2.0;

		float c  = channel(frag, uAngles.x, uDensity.x, near, 0.0);
		float mg = channel(frag, uAngles.y, uDensity.y, near, 1.0);
		float y  = channel(frag, uAngles.z, uDensity.z, near, 2.0);
		float k  = channel(frag, uAngles.w, uDensity.w, near, 3.0);

		// sobreimpresión: las tintas se multiplican sobre el papel (orden Y, M, C, K)
		vec3 col = uPaper;
		col *= mix(vec3(1.0), uInkY, y);
		col *= mix(vec3(1.0), uInkM, mg);
		col *= mix(vec3(1.0), uInkC, c);
		col *= mix(vec3(1.0), uInkK, k);

		gl_FragColor = vec4(col, 1.0);
	}
`;

// field blur: mezcla los 3 desenfoques (s) por zonas, según un ruido suave
const fieldShader = /* glsl */ `
	uniform float uFieldScale;    // tamaño de las manchas del campo de desenfoque (px reales)
	uniform float uSeed;
	float hash(vec2 p) {
		p = fract(p * vec2(123.34, 456.21));
		p += dot(p, p + 45.32);
		return fract(p.x * p.y);
	}
	float vnoise(vec2 p) {
		vec2 i = floor(p), f = fract(p);
		vec2 u = f * f * (3.0 - 2.0 * f);
		return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
		           mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
	}
	float field(vec2 p) {
		p = p / uFieldScale + vec2(uSeed * 17.13, uSeed * 7.71);
		float n = vnoise(p) * 0.7 + vnoise(p * 2.03 + 3.1) * 0.3;
		return smoothstep(0.15, 0.85, n);
	}
	vec3 finish(vec3 s, vec2 p) {
		float t = field(p);
		return vec3(t < 0.5 ? mix(s.r, s.g, t * 2.0) : mix(s.g, s.b, t * 2.0 - 1.0));
	}
`;


/* 2 -- Utils */

const DEG = Math.PI / 180;
const ARTBOARD = 3000; // ancho de referencia (px de Photoshop)

// color CSS -> vec3 0..1 sin gestión de color (el shader trabaja en sRGB)
function cssColorToVec3(value, fallback = '#000') {
	const probe = document.createElement('canvas').getContext('2d');
	probe.fillStyle = fallback;
	probe.fillStyle = (value || '').trim() || fallback;
	probe.fillRect(0, 0, 1, 1);
	const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
	return new THREE.Vector3(r / 255, g / 255, b / 255);
}

function num(value, fallback) {
	const n = parseFloat(value);
	return isNaN(n) ? fallback : n;
}

function list(value, fallback, length = 4) {
	if (!value) return fallback;
	const l = value.split(',').map((n) => parseFloat(n));
	return l.length === length && l.every((n) => !isNaN(n)) ? l : fallback;
}


/* 3 -- Class */

export default class HalftoneText {

	// valores por defecto (todos editables con data-halftone-*)
	static defaults = {
		blur: [6, 40],                  // desenfoque mín / máx (px a 3000)
		field: 450,                     // tamaño de las zonas del field blur (px a 3000)
		seed: 1,                        // variación del field blur
		dot: 12,                        // radio máximo del punto (px a 3000), como "max radius"
		dotS: null,                     // radio máximo en móvil (size-s); sin valor usa "dot"
		blurS: null,                    // desenfoque mín / máx en móvil; sin valor usa "blur"
		radius: 220,                    // radio de influencia del ratón (px a 3000)
		radiusS: null,                  // radio de influencia en móvil; sin valor usa "radius"
		softness: 0.5,                  // borde del radio: 0 duro, 1 suave
		base: 45,                       // ángulo base de los 4 canales
		angles: [75, 45, 15, 0],        // ángulos C, M, Y, K dentro del radio
		density: [0.75, 0.68, 0.67, 0.9], // carga de tinta C, M, Y, K (negro enriquecido)
		auto: 0.35,                     // velocidad del cursor automático (0 = apagado)
		intro: 2.4,                     // duración de la entrada en segundos (0 = sin entrada)
		introRandom: 0.6,               // 0 = barrido izquierda-derecha, 1 = al azar
		introGrow: 0.35,                // parte de la entrada que tarda cada punto en crecer
		follow: 0.18,                   // suavizado del seguimiento del ratón
		ret: 0.04,                      // suavizado al volver al recorrido automático
	};

	constructor(el, options = {}) {
		this.el = el;
		this.txt = el.querySelector('.unit-halftone-txt');
		// si el h1 lleva un svg (en línea o <img src="*.svg">) se dibuja la forma en vez del texto
		this.shape = this.txt.querySelector('svg, img');
		this.dpr = Math.min(window.devicePixelRatio || 1, 3);   // 3: pantallas de iPhone

		const d = el.dataset;
		const def = HalftoneText.defaults;
		this.params = Object.assign({
			blur: list(d.halftoneBlur, def.blur, 2),
			field: num(d.halftoneField, def.field),
			seed: num(d.halftoneSeed, def.seed),
			dot: num(d.halftoneDot, def.dot),
			dotS: num(d.halftoneDotS, def.dotS),
			blurS: list(d.halftoneBlurS, def.blurS, 2),
			radius: num(d.halftoneRadius, def.radius),
			radiusS: num(d.halftoneRadiusS, def.radiusS),
			softness: num(d.halftoneSoftness, def.softness),
			base: num(d.halftoneBase, def.base),
			angles: list(d.halftoneAngles, def.angles),
			density: list(d.halftoneDensity, def.density),
			auto: num(d.halftoneAuto, def.auto),
			intro: num(d.halftoneIntro, def.intro),
			introRandom: num(d.halftoneIntroRandom, def.introRandom),
			introGrow: num(d.halftoneIntroGrow, def.introGrow),
			follow: def.follow,
			ret: def.ret,
			autoIntro: true,
		}, options);

		this.mouse = new THREE.Vector2(-9999, -9999);
		this.mouseTarget = this.mouse.clone();
		this.strength = 0;
		this.strengthTarget = 0;
		this.pointer = this.mouse.clone();   // posición real del ratón
		this.hover = false;
		this.time = Math.random() * 100;      // tiempo del recorrido automático
		this.last = performance.now();
		this.path = { cx: 0, cy: 0, hw: 0, hh: 0 }; // zona del texto (px reales)
		this.introStart = null;            // se arranca cuando carga la tipografía
		this.dirty = true;

		if (!this.initGL()) {
			el.classList.add('no-webgl');
			return;
		}
		this.initTexture();
		this.bind();
		this.resize();
		this.loop = this.loop.bind(this);
		this.paused = false;
		this.raf = requestAnimationFrame(this.loop);
	}

	// deja de dibujar (p. ej. cuando algo lo tapa) y vuelve a dibujar donde estaba
	pause() {
		this.paused = true;
	}

	resume() {
		if (!this.paused) return;
		this.paused = false;
		this.last = performance.now();
		this.dirty = true;
		if (!this.raf) this.raf = requestAnimationFrame(this.loop);
	}

	initGL() {
		try {
			this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
		} catch (e) {
			return false;
		}
		this.renderer.setPixelRatio(this.dpr);
		this.canvas = this.renderer.domElement;
		this.canvas.classList.add('unit-halftone-canvas');
		this.canvas.setAttribute('aria-hidden', 'true');
		this.el.prepend(this.canvas);
		// iOS puede vaciar la GPU con la página en segundo plano: al volver se dibuja otra vez
		this.canvas.addEventListener('webglcontextrestored', () => this.draw());

		this.scene = new THREE.Scene();
		this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

		const styles = getComputedStyle(this.el);
		const ink = (name, fb) => cssColorToVec3(styles.getPropertyValue(name), fb);

		this.uniforms = {
			uTex: { value: null },
			uRes: { value: new THREE.Vector2(1, 1) },
			uCell: { value: 10 },
			uAngles: { value: new THREE.Vector4() },
			uBase: { value: 0 },
			uMouse: { value: this.mouse },
			uStrength: { value: 0 },
			uRadius: { value: 100 },
			uSoft: { value: 0.5 },
			uIntro: { value: 0 },
			uIntroRandom: { value: 0.6 },
			uIntroGrow: { value: 0.35 },
			uSweep: { value: new THREE.Vector2(0, 1) },
			uDensity: { value: new THREE.Vector4() },
			uInkC: { value: ink('--ink-c', '#00a0e3') },
			uInkM: { value: ink('--ink-m', '#ec4a96') },
			uInkY: { value: ink('--ink-y', '#ffe600') },
			uInkK: { value: ink('--ink-k', '#1a1a1a') },
			uPaper: { value: ink('--paper', '#ffffff') },
		};

		const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms });
		this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
		this.renderer.setClearColor(new THREE.Color(styles.getPropertyValue('--paper').trim() || '#ffffff'), 1);
		this.field = { uFieldScale: { value: 100 }, uSeed: { value: 1 } };
		this.blur = new TextBlur(this.renderer, { finish: fieldShader, uniforms: this.field });
		return true;
	}

	initTexture() {
		this.source = document.createElement('canvas');
		this.ctx = this.source.getContext('2d');
		this.texture = new THREE.CanvasTexture(this.source);
		this.texture.minFilter = THREE.LinearMipmapLinearFilter;
		this.texture.magFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = true;
	}

	bind() {
		// ratón: al pasar por encima · táctil: mientras el dedo toca la pantalla (css: touch-action)
		const track = (e) => {
			const r = this.el.getBoundingClientRect();
			this.pointer.set((e.clientX - r.left) * this.dpr, (r.height - (e.clientY - r.top)) * this.dpr);
			// hover = ratón sobre la zona del texto (ampliada con el radio de influencia)
			const { cx, cy, hw, hh } = this.path;
			const m = this.uniforms.uRadius.value * 0.5;
			const over = Math.abs(this.pointer.x - cx) < hw + m && Math.abs(this.pointer.y - cy) < hh + m;
			if (over && !this.hover && !this.params.auto && this.strength < 0.01) this.mouse.copy(this.pointer);
			this.hover = over;
		};
		this.el.addEventListener('pointerdown', track);
		this.el.addEventListener('pointermove', track);
		['pointerleave', 'pointercancel'].forEach((type) => this.el.addEventListener(type, () => { this.hover = false; }));
		this.el.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') this.hover = false; });

		this.ro = new ResizeObserver(() => this.resize());
		this.ro.observe(this.el);

		// dibujar con la tipografía ya cargada y arrancar la entrada
		// this.ready se resuelve cuando el texto ya está dibujado (útil para encadenar animaciones)
		// con { autoIntro: false } la entrada no arranca sola: se lanza con playIntro()
		const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
		this.ready = fonts.then(() => this.loadShape()).then(() => {
			this.draw();
			if (this.params.autoIntro) this.playIntro();
		});
	}

	// px a 3000 -> px reales del canvas
	get scale() {
		return (this.el.clientWidth * this.dpr) / ARTBOARD;
	}

	// móvil: --size-s de init.css (true por debajo de 720px)
	get isSmall() {
		return getComputedStyle(document.documentElement).getPropertyValue('--size-s').trim() === 'true';
	}

	update() {
		const p = this.params;
		const s = this.scale;
		const u = this.uniforms;
		const dot = this.isSmall && p.dotS ? p.dotS : p.dot;
		u.uCell.value = Math.max(2, dot * Math.SQRT2 * s);
		u.uRadius.value = (this.isSmall && p.radiusS ? p.radiusS : p.radius) * s;
		u.uSoft.value = p.softness;
		u.uBase.value = p.base * DEG;
		u.uAngles.value.set(...p.angles.map((a) => a * DEG));
		u.uDensity.value.set(...p.density);
		u.uIntroRandom.value = p.introRandom;
		u.uIntroGrow.value = Math.min(Math.max(p.introGrow, 0.02), 1);
		u.uSweep.value.set(this.path.cx - this.path.hw, this.path.hw * 2);
		if (!p.intro) u.uIntro.value = 1;
		// texto desenfocado por zonas (textura del shader)
		this.field.uFieldScale.value = Math.max(1, p.field * s);
		this.field.uSeed.value = p.seed;
		const [bMin, bMax] = this.blurRange;
		u.uTex.value = this.blur.render(this.texture, [bMin * s, ((bMin + bMax) / 2) * s, bMax * s]);
		this.dirty = true;
	}

	get blurRange() {
		return (this.isSmall && this.params.blurS) || this.params.blur;
	}

	// pinta el semitono; solo se calcula la zona del texto (el resto es papel), para que vaya fluido en el móvil
	// (setScissor va en px de CSS, con el origen abajo-izquierda, como path)
	paint() {
		const r = this.renderer;
		const { cx, cy, hw, hh } = this.path;
		const m = this.blurRange[1] * this.scale * 3 + this.uniforms.uCell.value * 2;
		const k = this.dpr;
		this.uniforms.uStrength.value = this.strength;
		r.setScissorTest(false);
		r.clear();
		r.setScissor((cx - hw - m) / k, (cy - hh - m) / k, (hw + m) * 2 / k, (hh + m) * 2 / k);
		r.setScissorTest(true);
		r.render(this.scene, this.camera);
		this.dirty = false;
	}

	resize() {
		const w = this.el.clientWidth;
		const h = this.el.clientHeight;
		if (!w || !h) return;
		this.renderer.setSize(w, h, false);
		this.uniforms.uRes.value.set(w * this.dpr, h * this.dpr);
		this.source.width = Math.round(w * this.dpr);
		this.source.height = Math.round(h * this.dpr);
		// la textura en GPU tiene tamaño fijo: al cambiar el tamaño hay que liberarla
		// para que three.js la vuelva a crear con las nuevas medidas
		this.texture.dispose();
		this.draw();
		// setSize borra el canvas: se vuelve a pintar ya, sin esperar al siguiente frame (si no, parpadea)
		this.paint();
	}

	// carga el svg como imagen para poder dibujarlo en el canvas 2D
	loadShape() {
		const el = this.shape;
		if (!el) return Promise.resolve();
		let src;
		if (el.tagName.toLowerCase() === 'img') {
			src = el.currentSrc || el.src;
		} else {
			// svg en línea: se copia como archivo, rasterizado a 3000px de ancho para que salga nítido
			const clone = el.cloneNode(true);
			const vb = el.viewBox && el.viewBox.baseVal;
			const ratio = vb && vb.width ? vb.height / vb.width : el.clientHeight / el.clientWidth;
			clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
			clone.setAttribute('width', ARTBOARD);
			clone.setAttribute('height', Math.round(ARTBOARD * ratio));
			const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' });
			src = URL.createObjectURL(blob);
		}
		const img = new Image();
		img.src = src;
		return img.decode()
			.then(() => { this.shapeImg = img; })
			.catch(() => console.warn('HalftoneText: no se pudo cargar el svg'));
	}

	// zona del texto o del svg (px reales, origen abajo-izquierda): para el cursor automático y el barrido
	layout() {
		const dpr = this.dpr;
		const box = this.el.getBoundingClientRect();
		const rect = (this.shape || this.txt).getBoundingClientRect();
		this.path = {
			cx: (rect.left - box.left + rect.width / 2) * dpr,
			cy: (box.bottom - rect.bottom + rect.height / 2) * dpr,
			hw: (rect.width / 2) * dpr,
			hh: (rect.height / 2) * dpr,
		};
		// al cargar, el cursor automático empieza ya sobre el texto
		if (this.mouse.x < -9000 && this.params.auto) {
			this.autoPosition(this.mouse);
			this.mouseTarget.copy(this.mouse);
		}
		return { box, rect };
	}

	// silueta del svg teñida de un color (usa la transparencia del svg, no sus colores)
	tinted(color, rect, box) {
		const c = this.tintCanvas || (this.tintCanvas = document.createElement('canvas'));
		c.width = this.source.width;   // reasignar el tamaño también limpia el canvas
		c.height = this.source.height;
		const t = c.getContext('2d');
		const dpr = this.dpr;
		t.drawImage(this.shapeImg, (rect.left - box.left) * dpr, (rect.top - box.top) * dpr, rect.width * dpr, rect.height * dpr);
		t.globalCompositeOperation = 'source-in';
		t.fillStyle = color;
		t.fillRect(0, 0, c.width, c.height);
		return c;
	}

	// dibuja el texto del DOM en blanco sobre negro; el desenfoque se hace después en la GPU (update)
	draw() {
		const ctx = this.ctx;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, this.source.width, this.source.height);

		const { box, rect } = this.layout();
		const glyphs = this.shape ? [] : this.glyphs();
		if (this.shape) {
			if (this.shapeImg && rect.width) ctx.drawImage(this.tinted('#fff', rect, box), 0, 0);
		} else {
			ctx.textAlign = 'left';
			ctx.textBaseline = 'alphabetic';
			ctx.fillStyle = '#fff';
			glyphs.forEach((g) => {
				ctx.font = g.font;
				ctx.fillText(g.ch, g.x, g.y);
			});
		}

		this.texture.needsUpdate = true;
		this.update();
	}

	// posición de cada letra tal y como la coloca el navegador (en px reales)
	glyphs() {
		const ctx = this.ctx;
		const dpr = this.dpr;
		const box = this.el.getBoundingClientRect();
		const walker = document.createTreeWalker(this.txt, NodeFilter.SHOW_TEXT);
		const range = document.createRange();
		const out = [];
		let node;
		while ((node = walker.nextNode())) {
			const cs = getComputedStyle(node.parentElement);
			const font = `${cs.fontStyle} ${cs.fontWeight} ${parseFloat(cs.fontSize) * dpr}px ${cs.fontFamily}`;
			ctx.font = font;
			const str = node.data;
			for (let i = 0; i < str.length;) {
				const step = str.codePointAt(i) > 0xffff ? 2 : 1;
				const ch = str.slice(i, i + step);
				if (ch.trim()) {
					range.setStart(node, i);
					range.setEnd(node, i + step);
					const rects = range.getClientRects();
					const rect = rects[rects.length - 1];
					if (rect && rect.width) {
						// el rect del rango es el área de contenido: arriba + ascent = línea base
						const ascent = ctx.measureText(ch).fontBoundingBoxAscent ?? rect.height * 0.8 * dpr;
						out.push({ ch, font, x: (rect.left - box.left) * dpr, y: (rect.top - box.top) * dpr + ascent });
					}
				}
				i += step;
			}
		}
		return out;
	}

	// oculta los puntos hasta que se llame a playIntro()
	hideIntro() {
		this.introStart = null;
		this.uniforms.uIntro.value = 0;
		this.dirty = true;
	}

	// (re)lanza la animación de entrada (seconds: duración; por defecto, data-halftone-intro)
	playIntro(seconds) {
		this.introStart = performance.now();
		this.introDir = 1;
		this.introDur = seconds || this.params.intro;
		this.uniforms.uIntro.value = this.params.intro ? 0 : 1;
		this.dirty = true;
	}

	// la misma animación de entrada, al revés: los puntos desaparecen (seconds: duración; por defecto la de la entrada)
	playOutro(seconds) {
		if (!this.params.intro || !this.uniforms.uIntro.value) return;   // si no se ve, no hay nada que sacar
		this.introStart = performance.now();
		this.introDir = -1;
		this.introDur = seconds || this.params.intro;
		this.dirty = true;
	}

	// recorrido automático: curva suave (suma de senos) dentro de la caja del texto
	autoPosition(target) {
		const t = this.time;
		const { cx, cy, hw, hh } = this.path;
		target.set(
			cx + hw * 0.95 * (0.65 * Math.sin(t * 0.71) + 0.35 * Math.sin(t * 1.37 + 1.3)),
			cy + hh * 0.75 * (0.6 * Math.sin(t * 0.93 + 2.1) + 0.4 * Math.sin(t * 1.81 + 0.4)),
		);
	}

	loop() {
		// si se tapa a mitad de la entrada, la termina antes de parar (si no, detrás se ve el texto a medio formar)
		const entering = this.introStart !== null && this.introDir > 0 && this.uniforms.uIntro.value < 1;
		if (this.paused && !entering) {
			this.raf = null;
			return;
		}
		const now = performance.now();
		const dt = Math.min((now - this.last) / 1000, 0.1);
		this.last = now;
		const auto = this.params.auto > 0;
		if (auto) this.time += dt * this.params.auto;

		// a dónde va el efecto: al ratón si está encima, si no al recorrido automático
		if (this.hover) this.mouseTarget.copy(this.pointer);
		else if (auto) this.autoPosition(this.mouseTarget);
		this.strengthTarget = this.hover || auto ? 1 : 0;
		const f = this.hover ? this.params.follow : this.params.ret;

		if (this.mouse.distanceTo(this.mouseTarget) > 0.5) {
			this.mouse.lerp(this.mouseTarget, f);
			this.dirty = true;
		}
		const ds = this.strengthTarget - this.strength;
		if (Math.abs(ds) > 0.002) {
			this.strength += ds * 0.08;
			this.dirty = true;
		} else if (this.strength !== this.strengthTarget) {
			this.strength = this.strengthTarget;
			this.dirty = true;
		}

		// entrada (introDir 1: de 0 a 1) o salida (-1: de 1 a 0)
		if (this.introStart !== null) {
			const t = Math.min((now - this.introStart) / ((this.introDur || this.params.intro) * 1000), 1);
			const v = this.introDir < 0 ? 1 - t : t;
			if (v !== this.uniforms.uIntro.value) {
				this.uniforms.uIntro.value = v;
				this.dirty = true;
			}
		}

		if (this.dirty) this.paint();
		this.raf = requestAnimationFrame(this.loop);
	}
}

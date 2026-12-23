/*
	Play: el "Bitmap" de Photoshop en el navegador (data-popup="play")
	Igual que en Photoshop: texto -> desenfoque -> mapa de bits con trama de semitono (Halftone Screen).

	1. El texto es HTML editable (.play-txt, contenteditable y color transparente): el cursor y la selección
	   son los del navegador, y el lienzo se dibuja en vivo mientras escribes, cada letra en la posición
	   en la que la pone el navegador (como el halftone de la home). La tipografía se cambia en el CSS.
	2. Se desenfoca: uniform (filtro blur) o irregular (3 desenfoques en los canales r, g, b que el shader
	   mezcla con un ruido suave).
	3. El shader convierte ese gris en blanco y negro con la trama: cada celda tiene una "función de punto"
	   (spot function) y un píxel es tinta si el gris supera el umbral de su posición en la celda.
	   circle = Round de Photoshop (a partir del 50% se invierte y hace el damero) · square · diamond ·
	   line · cross. angle gira la trama.

	Ajustes (PlayBitmap.defaults):
		weight      peso de la tipografía (100-900)
		blur        uniform | irregular
		amount      0-100: desenfoque, relativo al tamaño de letra
		shape       circle | line | cross | diamond | square
		angle       grados
		frequency   líneas de trama por alto de letra
	Solo dibuja cuando cambia algo (no hay animación continua).
*/

import * as THREE from 'three';
import TextBlur from './blur.js';

const SHAPES = ['line', 'cross', 'circle', 'square', 'diamond'];
const BLURS = ['uniform', 'irregular'];

const vertexShader = /* glsl */ `
	void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const fragmentShader = /* glsl */ `
	precision highp float;
	uniform sampler2D uTex;
	uniform vec2 uRes;
	uniform float uCell;      // px por celda de la trama
	uniform float uAngle;     // radianes
	uniform int uShape;       // 0 line · 1 cross · 2 circle · 3 square · 4 diamond
	uniform int uBlur;        // 0 uniform · 1 irregular
	uniform float uNoise;     // tamaño de las zonas del blur irregular (px)
	uniform float uSeed;
	uniform vec3 uInk;
	uniform vec3 uPaper;

	float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
	float noise(vec2 p) {
		vec2 i = floor(p), f = fract(p);
		vec2 u = f * f * (3.0 - 2.0 * f);
		return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
	}

	// umbral (0..1) de cada punto de la celda: la tinta aparece primero donde es más bajo
	float spot(vec2 q) {
		float a = abs(q.x), b = abs(q.y);
		if (uShape == 0) return b;                       // line
		if (uShape == 1) return min(a, b);               // cross
		if (uShape == 3) return max(a, b);               // square
		if (uShape == 4) return (a + b) * 0.5;           // diamond
		// circle (Round): círculos negros que al 50% hacen el damero y luego se convierten en círculos blancos.
		// Versión continua (coseno): la de Photoshop salta en la diagonal a + b = 1 y aquí dejaría un borde duro
		return (2.0 - cos(3.14159265 * a) - cos(3.14159265 * b)) * 0.25;
	}

	void main() {
		vec2 uv = gl_FragCoord.xy / uRes;
		vec3 src = texture2D(uTex, uv).rgb;
		float v = src.r;
		if (uBlur == 1) {
			float n = noise(gl_FragCoord.xy / uNoise) * 0.75 + noise(gl_FragCoord.xy / (uNoise * 0.37)) * 0.25;
			v = n < 0.5 ? mix(src.r, src.g, n * 2.0) : mix(src.g, src.b, (n - 0.5) * 2.0);
		}

		// coordenadas de la trama: giradas, en celdas, de -1 a 1 dentro de cada celda
		vec2 c = gl_FragCoord.xy - uRes * 0.5;
		float cs = cos(uAngle), sn = sin(uAngle);
		vec2 p = vec2(cs * c.x + sn * c.y, -sn * c.x + cs * c.y) / uCell;
		vec2 q = fract(p) * 2.0 - 1.0;

		float edge = v - spot(q);
		float ink = clamp(edge / max(fwidth(edge), 1e-4) + 0.5, 0.0, 1.0);
		if (v <= 0.002) ink = 0.0;
		gl_FragColor = vec4(mix(uPaper, uInk, ink), 1.0);
	}
`;

export default class PlayBitmap {
	static defaults = {
		weight: 700,
		blur: 'uniform',
		amount: 30,
		shape: 'circle',
		angle: 55,
		frequency: 20,
	};

	constructor(stage, txt, ink = '#1a1a1a', paper = '#ffffff') {
		this.stage = stage;
		this.txt = txt;
		this.settings = { ...PlayBitmap.defaults };
		txt.style.fontWeight = this.settings.weight;
		this.dpr = Math.min(window.devicePixelRatio || 1, 3);

		this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
		this.renderer.setPixelRatio(this.dpr);
		this.canvas = this.renderer.domElement;
		this.canvas.classList.add('play-canvas');
		stage.prepend(this.canvas);

		this.source = document.createElement('canvas');
		this.ctx = this.source.getContext('2d');
		this.texture = new THREE.CanvasTexture(this.source);
		this.texture.minFilter = THREE.LinearMipmapLinearFilter;
		this.texture.magFilter = THREE.LinearFilter;
		this.texture.generateMipmaps = true;
		this.blur = new TextBlur(this.renderer);
		this.canvas.addEventListener('webglcontextrestored', () => this.queue());

		this.uniforms = {
			uTex: { value: null },
			uRes: { value: new THREE.Vector2(1, 1) },
			uCell: { value: 10 },
			uAngle: { value: 0 },
			uShape: { value: 0 },
			uBlur: { value: 0 },
			uNoise: { value: 200 },
			uSeed: { value: Math.random() * 100 },
			uInk: { value: new THREE.Color(ink) },
			uPaper: { value: new THREE.Color(paper) },
		};
		this.scene = new THREE.Scene();
		this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
		this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: this.uniforms })));

		// en vivo: cada cambio del texto (o de su tamaño) se dibuja en el siguiente frame
		txt.addEventListener('input', () => this.queue());
		new ResizeObserver(() => this.resize()).observe(stage);
		document.fonts.ready.then(() => this.queue());
		this.resize();
	}

	resize() {
		const w = this.stage.clientWidth;
		const h = this.stage.clientHeight;
		if (!w || !h) return;
		this.renderer.setSize(w, h, false);
		this.source.width = Math.round(w * this.dpr);
		this.source.height = Math.round(h * this.dpr);
		this.uniforms.uRes.value.set(this.source.width, this.source.height);
		this.texture.dispose();   // la textura cambia de tamaño
		this.draw();
	}

	set(changes = {}) {
		Object.assign(this.settings, changes);
		// el peso se aplica al texto HTML (el lienzo copia su forma)
		if ('weight' in changes) this.txt.style.fontWeight = this.settings.weight;
		this.queue();
	}

	// lo que se ve en el lienzo, como archivo jpg (al momento: Safari solo deja compartir justo después de un clic)
	toFile(name) {
		this.draw();
		const data = atob(this.canvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
		return new File([Uint8Array.from(data, (ch) => ch.charCodeAt(0))], name, { type: 'image/jpeg' });
	}

	queue() {
		if (this.frame) return;
		this.frame = requestAnimationFrame(() => {
			this.frame = null;
			this.draw();
		});
	}

	// posición de cada letra tal y como la coloca el navegador (en px reales del lienzo)
	glyphs() {
		const ctx = this.ctx;
		const dpr = this.dpr;
		const box = this.stage.getBoundingClientRect();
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

	// 1. texto en el canvas 2D (blanco = tinta, sobre negro); 2. desenfoque en la GPU; 3. trama en el shader
	draw() {
		const { ctx, source: cv } = this;
		const s = this.settings;
		const W = cv.width, H = cv.height;
		if (!W || !H) return;
		const size = parseFloat(getComputedStyle(this.txt).fontSize) * this.dpr;
		const blurPx = (s.amount / 100) * size * 0.14;
		const glyphs = this.glyphs();

		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = '#000';
		ctx.fillRect(0, 0, W, H);
		ctx.textAlign = 'left';
		ctx.textBaseline = 'alphabetic';
		ctx.fillStyle = '#fff';
		glyphs.forEach((g) => {
			ctx.font = g.font;
			ctx.fillText(g.ch, g.x, g.y);
		});

		const u = this.uniforms;
		// 3 niveles, uno por canal: el blur irregular los mezcla por zonas; el uniforme solo usa el primero
		const levels = s.blur === 'irregular' ? [0.15, 0.6, 1.2] : [1, 1, 1];
		this.texture.needsUpdate = true;
		u.uTex.value = this.blur.render(this.texture, levels.map((k) => blurPx * k));
		u.uCell.value = Math.max(2, size / Math.max(1, s.frequency));
		u.uAngle.value = (s.angle * Math.PI) / 180;
		u.uShape.value = Math.max(0, SHAPES.indexOf(s.shape));
		u.uBlur.value = Math.max(0, BLURS.indexOf(s.blur));
		u.uNoise.value = size * 0.9;
		this.renderer.render(this.scene, this.camera);
	}
}

export { SHAPES, BLURS };


/*
	Barra de controles de Play: conecta el HTML con PlayBitmap.
	Inputs de número: data-play="ajuste" (amount, angle, frequency); el valor se limita a su min y max.
	Botones: dentro de [data-play-options="ajuste"] (blur, shape), con data-value.
	El elegido lleva .active y su icono pasa de la versión b a la w (icon-b-* -> icon-w-*).
*/

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/*
	Inputs de número como los de Adobe (data-scrub):
		drag sobre el input      a la derecha sube, a la izquierda baja (1 por cada SCRUB_PX px; con shift, de 10 en 10)
		clic sin arrastrar       entra en el campo para escribir (con el valor seleccionado)
		flechas arriba / abajo   de 1 en 1; con shift, de 10 en 10
	Cada cambio lanza un evento 'input', como si se hubiera escrito.
*/
const SCRUB_PX = 2;

function setNumber(input, value) {
	const v = clamp(Math.round(value), Number(input.min), Number(input.max));
	if (String(v) === input.value) return;
	input.value = v;
	input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function scrubInput(input) {
	let lastX = null;
	let rest = 0;
	let dragging = false;

	// el texto del campo no se arrastra (el drag and drop del navegador se tragaría el soltar el ratón)
	input.draggable = false;
	input.addEventListener('dragstart', (e) => e.preventDefault());

	const end = (e) => {
		if (lastX === null) return;
		const click = !dragging && e && e.type === 'pointerup';
		lastX = null;
		dragging = false;
		document.documentElement.classList.remove('is-scrubbing');
		window.removeEventListener('pointerup', end, true);
		window.removeEventListener('blur', end);
		if (click) {
			// clic sin arrastrar: entra en el campo para escribir
			input.focus();
			input.select();
		}
	};

	input.addEventListener('pointerdown', (e) => {
		// escribiendo dentro del campo: el ratón funciona normal (seleccionar texto)
		if (e.button !== 0 || document.activeElement === input) return;
		e.preventDefault();
		getSelection().removeAllRanges();
		lastX = e.clientX;
		rest = 0;
		dragging = false;
		try { input.setPointerCapture(e.pointerId); } catch (err) { }
		// el arrastre termina al soltar en cualquier sitio, aunque el input no se entere
		window.addEventListener('pointerup', end, true);
		window.addEventListener('blur', end);
	});
	input.addEventListener('pointermove', (e) => {
		if (lastX === null) return;
		// ya no hay botón pulsado (se soltó fuera de la ventana, p. ej.): se acaba
		if (!(e.buttons & 1)) return end(e);
		rest += e.clientX - lastX;
		lastX = e.clientX;
		if (!dragging && Math.abs(rest) < 3) return;
		if (!dragging) {
			dragging = true;
			document.documentElement.classList.add('is-scrubbing');
		}
		const steps = Math.trunc(rest / SCRUB_PX);
		if (!steps) return;
		rest -= steps * SCRUB_PX;
		setNumber(input, (Number(input.value) || 0) + steps * (e.shiftKey ? 10 : 1));
	});
	input.addEventListener('pointercancel', end);
	input.addEventListener('lostpointercapture', (e) => end(e));

	input.addEventListener('keydown', (e) => {
		if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
		e.preventDefault();
		setNumber(input, (Number(input.value) || 0) + (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1));
	});
	input.addEventListener('keyup', (e) => {
		if (e.key === 'Enter') input.blur();
	});
}

export function createPlay(section) {
	const stage = section.querySelector('[data-play-stage]');
	const txt = section.querySelector('.play-txt');
	const panel = section.querySelector('.play-panel');
	if (!stage || !txt || !panel) return null;
	const styles = getComputedStyle(document.documentElement);
	const bitmap = new PlayBitmap(stage, txt, styles.getPropertyValue('--ink-k').trim() || '#1a1a1a', styles.getPropertyValue('--paper').trim() || '#ffffff');
	panel.querySelectorAll('[data-scrub]').forEach(scrubInput);

	function sync() {
		const s = bitmap.settings;
		panel.querySelectorAll('[data-play]').forEach((input) => {
			if (document.activeElement !== input) input.value = s[input.dataset.play];
		});
		panel.querySelectorAll('[data-play-options]').forEach((list) => {
			list.querySelectorAll('[data-value]').forEach((b) => {
				const on = b.dataset.value === s[list.dataset.playOptions];
				b.classList.toggle('active', on);
				b.setAttribute('aria-pressed', on);
				b.className = b.className.replace(/\bicon-[bw]-/, on ? 'icon-w-' : 'icon-b-');
			});
		});
	}

	// inputs: en vivo mientras se escribe; al salir del campo se corrige a su rango
	panel.addEventListener('input', (e) => {
		const input = e.target.closest('[data-play]');
		if (!input || input.value === '') return;
		bitmap.set({ [input.dataset.play]: clamp(Number(input.value), Number(input.min), Number(input.max)) });
	});
	panel.addEventListener('change', (e) => {
		if (e.target.closest('[data-play]')) sync();
	});
	panel.addEventListener('focusout', (e) => {
		if (e.target.closest('[data-play]')) setTimeout(sync);
	});
	panel.addEventListener('click', (e) => {
		const option = e.target.closest('[data-play-options] [data-value]');
		if (!option) return;
		bitmap.set({ [option.closest('[data-play-options]').dataset.playOptions]: option.dataset.value });
		sync();
	});

	// size-s: "Controls" / "Close" abre y cierra los controles (también al tocar la capa con blur, .play-backdrop)
	const toggle = section.querySelector('.play-controls-toggle');
	function setControls(open) {
		section.classList.toggle('is-controls', open);
		if (!toggle) return;
		toggle.setAttribute('aria-expanded', open);
		// el cambio de texto lo anima el CSS (.is-controls)
		[...toggle.querySelector('.txt').children].forEach((el, i) => el.setAttribute('aria-hidden', open ? i === 0 : i === 1));
	}
	section.addEventListener('click', (e) => {
		if (e.target.closest('[data-play-controls]')) setControls(!section.classList.contains('is-controls'));
	});

	// compartir: la imagen en jpg. En táctil abre el menú de compartir del móvil; en escritorio (o si no se puede), se descarga
	section.addEventListener('click', async (e) => {
		if (!e.target.closest('[data-play-share]')) return;
		const file = bitmap.toFile('sara-urbina-play.jpg');
		if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
			try {
				return await navigator.share({ files: [file] });
			} catch (err) {
				if (err.name === 'AbortError') return;   // se ha cerrado el menú sin compartir
			}
		}
		const link = document.createElement('a');
		link.href = URL.createObjectURL(file);
		link.download = file.name;
		link.click();
		setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	});

	/*
		Avisos (.play-hint): entran al abrir Play (HINT_TIMES, en s) y se van al usarse lo que señalan:
		"Type anything here" al tocar o escribir el texto; "Control everything here" al usar la barra (o el botón Controls).
		Uno que ya se ha usado no vuelve a salir en esa visita.
	*/
	const HINT_TIMES = { txt: 2, controls: 3 };
	const hints = {
		txt: section.querySelector('.play-hint-txt'),
		controls: section.querySelector('.play-hint-controls'),
	};
	const hintUsed = { txt: false, controls: false };
	let hintTimers = [];
	const showHint = (name, on) => hints[name] && hints[name].classList.toggle('is-in', on);
	const useHint = (name) => {
		hintUsed[name] = true;
		showHint(name, false);
	};
	txt.addEventListener('pointerdown', () => useHint('txt'));
	txt.addEventListener('input', () => useHint('txt'));
	panel.addEventListener('pointerdown', () => useHint('controls'));
	panel.addEventListener('input', () => useHint('controls'));
	if (toggle) toggle.addEventListener('click', () => useHint('controls'));
	// el aviso de la barra va justo encima de ella, sea cual sea su alto
	new ResizeObserver(() => section.style.setProperty('--play-panel-h', `${panel.offsetHeight}px`)).observe(panel);

	function hintsOpen() {
		hintsClose();
		Object.keys(HINT_TIMES).forEach((name) => {
			if (!hintUsed[name]) hintTimers.push(setTimeout(() => section.classList.contains('active') && showHint(name, true), HINT_TIMES[name] * 1000));
		});
	}
	function hintsClose() {
		hintTimers.forEach(clearTimeout);
		hintTimers = [];
		Object.keys(hints).forEach((name) => showHint(name, false));
	}

	// el texto: solo texto plano (al pegar entra sin formato) y sin quedarse vacío
	txt.addEventListener('paste', (e) => {
		e.preventDefault();
		document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain'));
	});

	sync();
	return {
		bitmap,
		// al abrir: en escritorio deja el cursor al final del texto cuando ya se ve (en móvil no, saldría el teclado)
		open(delay = 1.6) {
			bitmap.resize();
			setControls(false);
			hintsOpen();
			clearTimeout(this.focusTimer);
			const small = getComputedStyle(document.documentElement).getPropertyValue('--size-s').trim() === 'true';
			if (small) return;
			this.focusTimer = setTimeout(() => {
				if (!section.classList.contains('active')) return;
				txt.focus({ preventScroll: true });
				const sel = getSelection();
				sel.selectAllChildren(txt);
				sel.collapseToEnd();
			}, delay * 1000);
		},
		close() {
			clearTimeout(this.focusTimer);
			hintsClose();
			setControls(false);
		},
	};
}
